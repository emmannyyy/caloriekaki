#!/usr/bin/env python3
"""Stream-parse BBBike Singapore.osm.gz into a compact SQLite routing & POI index.

Includes:
- Closed-way AND multipolygon-relation restricted areas: military, aeroway, golf, marina, private.
- Honest path_class on every edge: 'park' | 'roadside' | 'road' | 'crossing'.
- touches_road flag on nodes for accurate at-grade road crossing counts.
- Exclusion of edges inside restricted polygons unless explicitly public-foot tagged.
"""

from __future__ import annotations

import gzip
import json
import math
import os
import re
import sqlite3
import sys
import xml.etree.ElementTree as ET
from collections import defaultdict
from pathlib import Path
from typing import Dict, List, Set, Tuple

CACHE_DIR = Path(os.environ.get("ROUTE_CACHE_DIR", "/Volumes/Regular Files/Repos/caloriekaki-routes/cache"))
OSM_PATH = CACHE_DIR / "Singapore.osm.gz"
DB_PATH = CACHE_DIR / "sg_index.sqlite"

# Restrict to Singapore island (exclude Johor Bahru / Malaysia north of Causeway)
MIN_LAT, MAX_LAT = 1.21, 1.468
MIN_LNG, MAX_LNG = 103.59, 104.06

BANNED_HIGHWAYS = {
    "motorway",
    "motorway_link",
    "trunk",
    "trunk_link",
    "construction",
    "proposed",
    "raceway",
    "bus_guideway",
    "busway",
}
BANNED_ACCESS = {"private", "no", "military", "customers", "permit"}
CAR_FREE_HIGHWAYS = {"footway", "path", "cycleway", "pedestrian", "track", "steps", "bridleway"}
QUIET_ROADS = {"living_street", "service", "residential"}
CONNECTOR_ROADS = {"unclassified", "tertiary", "secondary", "tertiary_link", "secondary_link"}
CROSSING_ROAD_HIGHWAYS = {
    "primary",
    "primary_link",
    "secondary",
    "secondary_link",
    "tertiary",
    "tertiary_link",
    "unclassified",
    "residential",
    "living_street",
}
PARK_NAME_RE = re.compile(
    r"(park|connector|pcn|trail|promenade|boardwalk|corridor|waterway|garden|"
    r"beach|ridge|walk|bridge|quay|reservoir|track|loop|nature|green|coastal|dam|jetty|island)",
    re.I,
)

# Official NParks MacRitchie Nature Trail / Sime Track public connectors whose OSM geometry
# touches the boundary of SICC Bukit/Sime golf polygon (way 37586157). Both ways are tagged
# foot=yes on OSM and are part of the public 11 km NParks MacRitchie Trails loop.
# Source: https://www.nparks.gov.sg/visit/parks/park-detail/macritchie-reservoir-park
WHITELISTED_GOLF_BOUNDARY_WAYS: Dict[int, Set[int]] = {
    37586157: {149899210, 51814834},
}


def haversine_m(lat1: float, lng1: float, lat2: float, lng2: float) -> float:
    r = 6_371_000.0
    p1 = math.radians(lat1)
    p2 = math.radians(lat2)
    dp = p2 - p1
    dl = math.radians(lng2 - lng1)
    a = math.sin(dp / 2) ** 2 + math.cos(p1) * math.cos(p2) * math.sin(dl / 2) ** 2
    return 2.0 * r * math.asin(min(1.0, math.sqrt(a)))


def point_in_poly(lat: float, lng: float, ring: List[Tuple[float, float]]) -> bool:
    inside = False
    n = len(ring)
    j = n - 1
    for i in range(n):
        yi, xi = ring[i]
        yj, xj = ring[j]
        if ((yi > lat) != (yj > lat)) and (lng < (xj - xi) * (lat - yi) / ((yj - yi) or 1e-12) + xi):
            inside = not inside
        j = i
    return inside


def restricted_kind_for_tags(tags: Dict[str, str]) -> str | None:
    landuse = tags.get("landuse", "")
    aeroway = tags.get("aeroway", "")
    leisure = tags.get("leisure", "")
    access = tags.get("access", "")
    foot = tags.get("foot", "")

    if landuse == "military" or "military" in tags:
        return "military"
    if aeroway in {"runway", "taxiway", "apron", "aerodrome"}:
        return "aeroway"
    if leisure == "golf_course":
        return "golf"
    if leisure == "marina":
        return "marina"
    if (
        access in {"private", "no"}
        and foot not in {"yes", "designated", "permissive"}
        and not tags.get("highway")
        and (
            landuse in {"residential", "industrial", "commercial", "construction", "quarry", "depot", "railway", "cemetery", "education"}
            or leisure in {"resort", "club", "sports_centre", "golf_course", "marina", "park"}
            or tags.get("amenity") in {"school", "college", "prison", "bus_station", "depot", "parking"}
            or tags.get("man_made") in {"works", "wastewater_plant", "water_works", "desalination_plant", "storage_tank"}
            or tags.get("area") == "yes"
        )
    ):
        # Skip tiny building-like enclosures where only perimeter polygons matter
        return "private"
    return None


def stitch_rings(segments: List[List[int]]) -> List[List[int]]:
    """Stitch unordered OSM relation outer way node lists into closed rings."""
    pool = [list(s) for s in segments if len(s) >= 2]
    rings: List[List[int]] = []
    while pool:
        ring = pool.pop(0)
        changed = True
        while changed and ring[0] != ring[-1]:
            changed = False
            for idx, seg in enumerate(pool):
                if seg[0] == ring[-1]:
                    ring.extend(seg[1:])
                    pool.pop(idx)
                    changed = True
                    break
                if seg[-1] == ring[-1]:
                    ring.extend(reversed(seg[:-1]))
                    pool.pop(idx)
                    changed = True
                    break
                if seg[-1] == ring[0]:
                    ring = seg[:-1] + ring
                    pool.pop(idx)
                    changed = True
                    break
                if seg[0] == ring[0]:
                    ring = list(reversed(seg[1:])) + ring
                    pool.pop(idx)
                    changed = True
                    break
        if len(ring) >= 4 and ring[0] == ring[-1]:
            rings.append(ring)
    return rings


def classify_way(tags: Dict[str, str]) -> Tuple[str, int, float, int] | None:
    """Return (path_class, is_car_free, weight_multiplier, is_track_ring) or None if disallowed."""
    hw = tags.get("highway", "")
    leisure = tags.get("leisure", "")
    access = tags.get("access", "")
    foot = tags.get("foot", "")
    service = tags.get("service", "")
    fw = tags.get("footway", "")

    if hw in BANNED_HIGHWAYS:
        return None
    if access in BANNED_ACCESS and foot not in {"yes", "designated", "permissive"}:
        return None
    if foot in {"no", "private", "use_sidepath"}:
        return None
    if tags.get("area") == "yes" and leisure != "track":
        return None

    if leisure == "track" and tags.get("sport", "running") in {"running", "athletics", ""}:
        return ("park", 1, 1.0, 1)

    if hw in CAR_FREE_HIGHWAYS:
        if fw == "crossing":
            return ("crossing", 0, 1.6, 0)
        if fw == "sidewalk" or tags.get("is_sidepath") == "yes" or tags.get("cycleway") == "sidewalk":
            return ("roadside", 0, 1.85, 0)
        mult = 1.3 if hw == "steps" else 1.0
        return ("park", 1, mult, 0)

    if hw in QUIET_ROADS:
        if service in {"driveway", "parking_aisle", "emergency_access"}:
            return ("road", 0, 7.0, 0)
        return ("road", 0, 4.5, 0)

    if hw in CONNECTOR_ROADS:
        return ("road", 0, 9.0, 0)

    if hw == "primary" and tags.get("sidewalk") in {"yes", "both", "left", "right"}:
        return ("road", 0, 14.0, 0)

    return None


def main() -> int:
    if not OSM_PATH.exists():
        raise FileNotFoundError(f"Missing {OSM_PATH}; run 01_download_sources.py first")

    tmp_db = DB_PATH.with_suffix(".sqlite.tmp")
    if tmp_db.exists():
        tmp_db.unlink()

    print("Pass 0: scanning restricted multipolygon relations ...")
    needed_rel_ways: Set[int] = set()
    rel_specs: List[Tuple[int, str, str, List[int]]] = []
    with gzip.open(OSM_PATH, "rb") as gz:
        for _, elem in ET.iterparse(gz, events=("end",)):
            if elem.tag == "relation":
                rid = int(elem.attrib["id"])
                tags = {}
                outers: List[int] = []
                for c in elem:
                    if c.tag == "member" and c.attrib.get("type") == "way" and c.attrib.get("role", "outer") in {"outer", ""}:
                        outers.append(int(c.attrib["ref"]))
                    elif c.tag == "tag":
                        tags[c.attrib["k"]] = c.attrib["v"]
                if tags.get("type") == "multipolygon" and outers:
                    rk = restricted_kind_for_tags(tags)
                    if rk is not None:
                        rel_specs.append((rid, rk, tags.get("name", ""), outers))
                        needed_rel_ways.update(outers)
                elem.clear()
            elif elem.tag in ("node", "way"):
                elem.clear()
    print(f"  found {len(rel_specs)} restricted multipolygon relations referencing {len(needed_rel_ways)} ways")

    conn = sqlite3.connect(tmp_db)
    cur = conn.cursor()
    cur.executescript(
        """
        PRAGMA journal_mode=OFF;
        PRAGMA synchronous=OFF;
        CREATE TABLE edges (
            u INTEGER NOT NULL,
            v INTEGER NOT NULL,
            dist_m REAL NOT NULL,
            cost REAL NOT NULL,
            is_car_free INTEGER NOT NULL,
            path_class TEXT NOT NULL,
            highway TEXT,
            surface TEXT,
            lit TEXT,
            covered TEXT,
            bridge TEXT,
            tunnel TEXT,
            footway TEXT,
            name TEXT,
            way_id INTEGER NOT NULL
        );
        CREATE TABLE nodes (
            id INTEGER PRIMARY KEY,
            lat REAL NOT NULL,
            lng REAL NOT NULL,
            is_crossing INTEGER NOT NULL DEFAULT 0,
            touches_road INTEGER NOT NULL DEFAULT 0
        );
        CREATE TABLE tracks (
            way_id INTEGER PRIMARY KEY,
            name TEXT,
            surface TEXT,
            perimeter_m REAL,
            center_lat REAL,
            center_lng REAL,
            coords_json TEXT
        );
        CREATE TABLE pois (
            id INTEGER NOT NULL,
            kind TEXT NOT NULL,
            lat REAL NOT NULL,
            lng REAL NOT NULL,
            name TEXT
        );
        CREATE TABLE restricted_polys (
            way_id INTEGER PRIMARY KEY,
            kind TEXT NOT NULL,
            name TEXT,
            min_lat REAL, max_lat REAL, min_lng REAL, max_lng REAL,
            coords_json TEXT
        );
        CREATE TABLE shade_polys (
            way_id INTEGER PRIMARY KEY,
            kind TEXT NOT NULL,
            min_lat REAL, max_lat REAL, min_lng REAL, max_lng REAL,
            coords_json TEXT
        );
        """
    )

    print("Pass 1: collecting node coordinates, ways, POIs, and polygons ...")
    node_lat: Dict[int, float] = {}
    node_lng: Dict[int, float] = {}
    crossing_nodes: Set[int] = set()
    motor_road_nodes: Set[int] = set()
    poi_rows: List[Tuple[int, str, float, float, str]] = []
    mrt_seen: Dict[str, Tuple[int, float, float]] = {}

    raw_edges: List[Tuple] = []
    track_batch: List[Tuple] = []
    way_coords_for_rels: Dict[int, List[Tuple[float, float]]] = {}
    rel_way_nodes: Dict[int, List[int]] = {}
    restricted_rows: List[Tuple[int, str, str, float, float, float, float, List[Tuple[float, float]]]] = []
    shade_batch: List[Tuple] = []

    way_count = 0
    with gzip.open(OSM_PATH, "rb") as gz:
        for _, elem in ET.iterparse(gz, events=("end",)):
            tag = elem.tag
            if tag == "node":
                nid = int(elem.attrib["id"])
                lat = float(elem.attrib["lat"])
                lng = float(elem.attrib["lon"])
                if MIN_LAT <= lat <= MAX_LAT and MIN_LNG <= lng <= MAX_LNG:
                    node_lat[nid] = lat
                    node_lng[nid] = lng
                    tags = {c.attrib["k"]: c.attrib["v"] for c in elem if c.tag == "tag"}
                    if tags:
                        if tags.get("highway") == "crossing":
                            crossing_nodes.add(nid)
                        amenity = tags.get("amenity", "")
                        if amenity == "toilets" and tags.get("access", "") not in {"private", "no", "customers"}:
                            poi_rows.append((nid, "toilet", lat, lng, tags.get("name", "")))
                        elif amenity == "drinking_water":
                            poi_rows.append((nid, "water", lat, lng, tags.get("name", "")))
                        elif tags.get("railway") == "station" and lat <= 1.455 and (
                            tags.get("station") in {"subway", "light_rail"}
                            or "MRT" in tags.get("network", "").upper()
                            or "LRT" in tags.get("network", "").upper()
                        ):
                            name = tags.get("name:en") or tags.get("name") or ""
                            if name and "DEPOT" not in name.upper() and name not in mrt_seen:
                                mrt_seen[name] = (nid, lat, lng)
                elem.clear()

            elif tag == "way":
                way_count += 1
                if way_count % 50000 == 0:
                    print(f"  processed {way_count} ways, {len(raw_edges)} undirected segments ...")
                wid = int(elem.attrib["id"])
                nds: List[int] = []
                tags = {}
                for c in elem:
                    if c.tag == "nd":
                        nds.append(int(c.attrib["ref"]))
                    elif c.tag == "tag":
                        tags[c.attrib["k"]] = c.attrib["v"]
                elem.clear()

                if len(nds) < 2:
                    continue

                if wid in needed_rel_ways:
                    rel_way_nodes[wid] = nds

                is_closed = nds[0] == nds[-1] and len(nds) >= 4
                if is_closed and 8 <= len(nds) <= 120:
                    rcoords = [(node_lat[n], node_lng[n]) for n in nds if n in node_lat]
                    if len(rcoords) >= 8:
                        rperim = sum(
                            haversine_m(rcoords[i - 1][0], rcoords[i - 1][1], rcoords[i][0], rcoords[i][1])
                            for i in range(1, len(rcoords))
                        )
                        if 365.0 <= rperim <= 430.0:
                            way_coords_for_rels[wid] = rcoords

                if not tags:
                    continue

                hw = tags.get("highway", "")
                if hw in CROSSING_ROAD_HIGHWAYS and tags.get("bridge") not in {"yes", "viaduct"} and tags.get("tunnel") not in {"yes", "culvert"}:
                    for n in nds:
                        if n in node_lat:
                            motor_road_nodes.add(n)

                # MRT/LRT stations mapped as building/platform ways in OSM
                if tags.get("railway") == "station" and (
                    tags.get("station") in {"subway", "light_rail"}
                    or "MRT" in tags.get("network", "").upper()
                    or "LRT" in tags.get("network", "").upper()
                ):
                    mname = tags.get("name:en") or tags.get("name") or ""
                    if mname and "DEPOT" not in mname.upper() and mname not in mrt_seen:
                        mcoords = [(node_lat[n], node_lng[n]) for n in nds if n in node_lat]
                        if mcoords:
                            mlat = sum(p[0] for p in mcoords) / len(mcoords)
                            mlng = sum(p[1] for p in mcoords) / len(mcoords)
                            if mlat <= 1.455:
                                mrt_seen[mname] = (wid, mlat, mlng)

                landuse = tags.get("landuse", "")
                leisure = tags.get("leisure", "")
                natural = tags.get("natural", "")

                if is_closed:
                    coords = [(node_lat[n], node_lng[n]) for n in nds if n in node_lat]
                    if len(coords) >= 4:
                        lats = [p[0] for p in coords]
                        lngs = [p[1] for p in coords]
                        rk = restricted_kind_for_tags(tags)
                        if rk is not None:
                            # Keep private polygons only if reasonably substantial (>= 30m span)
                            if rk in {"military", "aeroway", "golf", "marina"} or (
                                (max(lats) - min(lats)) * 111_000 >= 25.0
                                or (max(lngs) - min(lngs)) * 111_000 >= 25.0
                            ):
                                restricted_rows.append(
                                    (wid, rk, tags.get("name", ""), min(lats), max(lats), min(lngs), max(lngs), coords)
                                )
                        if natural == "wood" or landuse == "forest" or leisure == "nature_reserve":
                            shade_batch.append(
                                (wid, natural or landuse or leisure, min(lats), max(lats), min(lngs), max(lngs), json.dumps(coords))
                            )

                if is_closed and leisure == "track" and tags.get("sport", "running") in {"running", "athletics", ""}:
                    coords = [(node_lat[n], node_lng[n]) for n in nds if n in node_lat]
                    if len(coords) >= 8:
                        perim = sum(
                            haversine_m(coords[i - 1][0], coords[i - 1][1], coords[i][0], coords[i][1])
                            for i in range(1, len(coords))
                        )
                        if 350.0 <= perim <= 480.0:
                            c_lat = sum(p[0] for p in coords[:-1]) / (len(coords) - 1)
                            c_lng = sum(p[1] for p in coords[:-1]) / (len(coords) - 1)
                            track_batch.append(
                                (wid, tags.get("name", ""), tags.get("surface", "tartan"), perim, c_lat, c_lng, json.dumps(coords))
                            )

                cls = classify_way(tags)
                if cls is None:
                    continue
                path_class, is_cf, mult, _ = cls
                hw_val = hw or ("track" if leisure == "track" else "")
                surface = tags.get("surface", "")
                lit = tags.get("lit", "")
                covered = tags.get("covered", "")
                bridge = tags.get("bridge", "")
                tunnel = tags.get("tunnel", "")
                footway = tags.get("footway", "")
                name = tags.get("name", "")
                explicit_public_foot = (
                    tags.get("foot") in {"yes", "designated", "permissive"}
                    and tags.get("access", "") not in {"private", "no"}
                )

                for i in range(1, len(nds)):
                    u = nds[i - 1]
                    v = nds[i]
                    if u == v or u not in node_lat or v not in node_lat:
                        continue
                    dist = haversine_m(node_lat[u], node_lng[u], node_lat[v], node_lng[v])
                    if dist <= 0.1 or dist > 250.0:
                        continue
                    raw_edges.append((
                        u, v, dist, mult, is_cf, path_class, hw_val, surface,
                        lit, covered, bridge, tunnel, footway, name, wid, explicit_public_foot,
                    ))

            elif tag == "relation":
                rid = int(elem.attrib["id"])
                tags = {}
                inners: List[int] = []
                for c in elem:
                    if c.tag == "member" and c.attrib.get("type") == "way" and c.attrib.get("role") == "inner":
                        inners.append(int(c.attrib["ref"]))
                    elif c.tag == "tag":
                        tags[c.attrib["k"]] = c.attrib["v"]
                if (
                    tags.get("leisure") == "track"
                    and tags.get("access", "") not in {"private", "no"}
                    and tags.get("sport", "running") in {"running", "athletics", ""}
                ):
                    for wid_in in inners:
                        rcoords = way_coords_for_rels.get(wid_in)
                        if not rcoords:
                            continue
                        perim = sum(
                            haversine_m(rcoords[i - 1][0], rcoords[i - 1][1], rcoords[i][0], rcoords[i][1])
                            for i in range(1, len(rcoords))
                        )
                        if 370.0 <= perim <= 425.0:
                            c_lat = sum(p[0] for p in rcoords[:-1]) / (len(rcoords) - 1)
                            c_lng = sum(p[1] for p in rcoords[:-1]) / (len(rcoords) - 1)
                            track_batch.append(
                                (wid_in, tags.get("name", ""), tags.get("surface", "tartan"), perim, c_lat, c_lng, json.dumps(rcoords))
                            )
                elem.clear()

    # Stitch restricted multipolygon relations into closed outer rings
    print("Stitching restricted multipolygon relations ...")
    rel_poly_count = 0
    for rid, rk, rname, outers in rel_specs:
        segs = [rel_way_nodes[w] for w in outers if w in rel_way_nodes]
        rings = stitch_rings(segs)
        for idx, ring_nids in enumerate(rings):
            coords = [(node_lat[n], node_lng[n]) for n in ring_nids if n in node_lat]
            if len(coords) < 4:
                continue
            lats = [p[0] for p in coords]
            lngs = [p[1] for p in coords]
            poly_id = -(rid * 100 + idx)
            restricted_rows.append(
                (poly_id, rk, rname, min(lats), max(lats), min(lngs), max(lngs), coords)
            )
            rel_poly_count += 1
    print(f"  stitched {rel_poly_count} outer rings from restricted relations; total restricted polys={len(restricted_rows)}")

    # Build spatial grids for fast roadside proximity and restricted-polygon checks
    print("Building road-proximity and restricted-polygon spatial grids ...")
    motor_grid: Dict[Tuple[int, int], List[Tuple[float, float]]] = defaultdict(list)
    MSTEP = 0.0004
    for nid in motor_road_nodes:
        la, ln = node_lat[nid], node_lng[nid]
        motor_grid[(int(la / MSTEP), int(ln / MSTEP))].append((la, ln))

    restr_grid: Dict[Tuple[int, int], List[int]] = defaultdict(list)
    RSTEP = 0.005
    for idx, (_, rk, _, min_lat, max_lat, min_lng, max_lng, _) in enumerate(restricted_rows):
        # Skip huge generic private residential areas only? No — keep ALL restricted polys in grid!
        for gx in range(int(min_lat / RSTEP), int(max_lat / RSTEP) + 1):
            for gy in range(int(min_lng / RSTEP), int(max_lng / RSTEP) + 1):
                restr_grid[(gx, gy)].append(idx)

    print("Filtering edges & classifying roadside footways ...")
    edge_batch: List[Tuple] = []
    used_nodes: Set[int] = set()
    class_counts: Dict[str, int] = defaultdict(int)
    dropped_restricted = 0
    edge_count = 0

    for item in raw_edges:
        (
            u, v, dist, mult, is_cf, path_class, hw_val, surface,
            lit, covered, bridge, tunnel, footway, name, wid, explicit_public_foot,
        ) = item
        ulat, ulng = node_lat[u], node_lng[u]
        vlat, vlng = node_lat[v], node_lng[v]
        mlat, mlng = (ulat + vlat) * 0.5, (ulng + vlng) * 0.5

        # Exclude edges inside restricted polygons unless explicitly marked public foot access
        in_hard_restr = False
        r_candidates = restr_grid.get((int(mlat / RSTEP), int(mlng / RSTEP)))
        if r_candidates:
            for ridx in r_candidates:
                r_wid, rk, _, min_lat, max_lat, min_lng, max_lng, ring = restricted_rows[ridx]
                if wid in WHITELISTED_GOLF_BOUNDARY_WAYS.get(r_wid, ()):
                    continue
                if min_lat <= mlat <= max_lat and min_lng <= mlng <= max_lng:
                    if point_in_poly(mlat, mlng, ring):
                        if rk in {"military", "aeroway", "golf", "marina"} or not explicit_public_foot:
                            in_hard_restr = True
                            break
        if in_hard_restr:
            dropped_restricted += 1
            continue

        # Reclassify unnamed footways running within 12 m of a motorized street as 'roadside'
        if (
            path_class == "park"
            and hw_val == "footway"
            and bridge not in {"yes", "viaduct"}
            and tunnel not in {"yes", "culvert"}
            and not (name and PARK_NAME_RE.search(name))
        ):
            gx, gy = int(mlat / MSTEP), int(mlng / MSTEP)
            near_road = False
            for dx in (-1, 0, 1):
                if near_road:
                    break
                for dy in (-1, 0, 1):
                    pts = motor_grid.get((gx + dx, gy + dy))
                    if not pts:
                        continue
                    for rla, rln in pts:
                        if abs(rla - mlat) < 0.00012 and abs(rln - mlng) < 0.00012:
                            if haversine_m(mlat, mlng, rla, rln) <= 12.0:
                                near_road = True
                                break
                    if near_road:
                        break
            if near_road:
                path_class = "roadside"
                is_cf = 0
                mult = 1.65

        cost = dist * mult
        edge_batch.append((u, v, dist, cost, is_cf, path_class, hw_val, surface, lit, covered, bridge, tunnel, footway, name, wid))
        edge_batch.append((v, u, dist, cost, is_cf, path_class, hw_val, surface, lit, covered, bridge, tunnel, footway, name, wid))
        used_nodes.add(u)
        used_nodes.add(v)
        class_counts[path_class] += 1
        edge_count += 2

        if len(edge_batch) >= 25000:
            cur.executemany(
                "INSERT INTO edges VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)", edge_batch
            )
            edge_batch.clear()

    if edge_batch:
        cur.executemany("INSERT INTO edges VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)", edge_batch)
    if track_batch:
        cur.executemany("INSERT OR REPLACE INTO tracks VALUES (?,?,?,?,?,?,?)", track_batch)
    if restricted_rows:
        cur.executemany(
            "INSERT OR REPLACE INTO restricted_polys VALUES (?,?,?,?,?,?,?,?)",
            [
                (wid, rk, rname, min_lat, max_lat, min_lng, max_lng, json.dumps(ring))
                for wid, rk, rname, min_lat, max_lat, min_lng, max_lng, ring in restricted_rows
            ],
        )
    if shade_batch:
        cur.executemany("INSERT OR REPLACE INTO shade_polys VALUES (?,?,?,?,?,?,?)", shade_batch)

    for name, (nid, lat, lng) in mrt_seen.items():
        poi_rows.append((nid, "mrt", lat, lng, name))
    cur.executemany("INSERT INTO pois VALUES (?,?,?,?,?)", poi_rows)

    print(f"Inserting {len(used_nodes)} used graph nodes ...")
    node_batch = [
        (
            nid,
            node_lat[nid],
            node_lng[nid],
            1 if nid in crossing_nodes else 0,
            1 if nid in motor_road_nodes else 0,
        )
        for nid in used_nodes
    ]
    cur.executemany("INSERT INTO nodes VALUES (?,?,?,?,?)", node_batch)

    cur.executescript(
        """
        CREATE INDEX idx_edges_u ON edges(u);
        CREATE INDEX idx_pois_kind ON pois(kind);
        """
    )
    conn.commit()
    conn.close()
    tmp_db.replace(DB_PATH)

    by_rk: Dict[str, int] = defaultdict(int)
    for r in restricted_rows:
        by_rk[r[1]] += 1

    print(
        f"DONE {DB_PATH} ({DB_PATH.stat().st_size / 1_048_576:.1f} MB): "
        f"{len(used_nodes)} nodes, {edge_count} directed edges "
        f"(dropped {dropped_restricted} inside restricted polys), "
        f"path_class={dict(class_counts)}, "
        f"tracks={len(track_batch)}, MRTs={len(mrt_seen)}, "
        f"restricted={dict(by_rk)}, shade_polys={len(shade_batch)}, "
        f"toilets={sum(1 for p in poi_rows if p[1]=='toilet')}, "
        f"water={sum(1 for p in poi_rows if p[1]=='water')}"
    )
    return 0


if __name__ == "__main__":
    sys.exit(main())

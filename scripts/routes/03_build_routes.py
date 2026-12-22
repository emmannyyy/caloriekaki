#!/usr/bin/env python3
"""Build verified Singapore running routes from sg_index.sqlite + Copernicus DEM.

Enforces hard geometry & honesty gates:
1. No out-and-back spur > 40 m inside a loop, one-way, or outbound half of out-and-back.
2. No doubled undirected edge segment > 40 m (unless allowedSharedStemM is declared).
3. Loops and tracks must close within 1.5 m (start == finish).
4. Out-and-back routes simplify the outbound half first, then emit an exact mirror.
5. Zero vertices or edge midpoints inside military, aeroway, golf, marina, or private polygons.
6. Stored distanceKm is computed strictly from the decoded final encodedPolyline.
7. Car-free park/PCN vs beside-a-road vs street/crossing computed from OSM path_class tags.
8. Elevation uses 5-pt smooth + 4 m deadband; flat routes hide climb & chart; hilly routes round to 10 m as Estimate.
"""

from __future__ import annotations

import heapq
import json
import math
import os
import sqlite3
import sys
from collections import defaultdict
from pathlib import Path
from typing import Dict, List, Optional, Set, Tuple

from dem_reader import GeoTiffDemReader

REPO_ROOT = Path(__file__).resolve().parents[2]
CACHE_DIR = Path(os.environ.get("ROUTE_CACHE_DIR", "/Volumes/Regular Files/Repos/caloriekaki-routes/cache"))
OUT_DIR = Path(os.environ.get("ROUTE_OUT_DIR", "/Volumes/Regular Files/Repos/caloriekaki-routes"))
DB_PATH = CACHE_DIR / "sg_index.sqlite"
SPECS_PATH = Path(__file__).resolve().parent / "route_specs.json"
OUT_JSON = REPO_ROOT / "src/features/running/data/routes.generated.json"
COMPARISON_MD = OUT_DIR / "published_comparison.md"
RESTRICTED_MD = OUT_DIR / "restricted_audit.md"

EARTH_R = 6_371_000.0

# Official NParks MacRitchie Nature Trail (11 km) public corridor touches SICC Bukit/Sime
# golf polygon edge (way 37586157) along OSM foot=yes ways 149899210 & 51814834.
# Source: https://www.nparks.gov.sg/visit/parks/park-detail/macritchie-reservoir-park
MACRITCHIE_WHITELIST_POLY_ID = 37586157
MACRITCHIE_WHITELIST_ANCHORS = [(1.3428, 103.8149), (1.3465, 103.8045)]


def haversine_m(lat1: float, lng1: float, lat2: float, lng2: float) -> float:
    p1, p2 = math.radians(lat1), math.radians(lat2)
    dp = p2 - p1
    dl = math.radians(lng2 - lng1)
    a = math.sin(dp / 2) ** 2 + math.cos(p1) * math.cos(p2) * math.sin(dl / 2) ** 2
    return 2.0 * EARTH_R * math.asin(min(1.0, math.sqrt(a)))


def polyline_length_m(coords: List[Tuple[float, float]]) -> float:
    return sum(
        haversine_m(coords[i - 1][0], coords[i - 1][1], coords[i][0], coords[i][1])
        for i in range(1, len(coords))
    )


def dist_point_to_seg_m(lat: float, lng: float, a: Tuple[float, float], b: Tuple[float, float]) -> float:
    m_lat = 111_132.92
    m_lng = 111_412.84 * math.cos(math.radians(lat))
    x1, y1 = (a[1] - lng) * m_lng, (a[0] - lat) * m_lat
    x2, y2 = (b[1] - lng) * m_lng, (b[0] - lat) * m_lat
    dx, dy = x2 - x1, y2 - y1
    seg2 = dx * dx + dy * dy
    t = max(0.0, min(1.0, -(x1 * dx + y1 * dy) / seg2)) if seg2 > 0 else 0.0
    return math.hypot(x1 + t * dx, y1 + t * dy)


def rdp_simplify(coords: List[Tuple[float, float]], tol_m: float = 5.0) -> List[Tuple[float, float]]:
    if len(coords) <= 2:
        return list(coords)
    keep = [False] * len(coords)
    keep[0] = True
    keep[-1] = True
    stack = [(0, len(coords) - 1)]
    while stack:
        s, e = stack.pop()
        if e - s <= 1:
            continue
        max_d = -1.0
        idx = s
        for i in range(s + 1, e):
            d = dist_point_to_seg_m(coords[i][0], coords[i][1], coords[s], coords[e])
            if d > max_d:
                max_d = d
                idx = i
        if max_d > tol_m:
            keep[idx] = True
            stack.append((s, idx))
            stack.append((idx, e))
    return [c for c, k in zip(coords, keep) if k]


def encode_polyline(coords: List[Tuple[float, float]]) -> str:
    last_lat = 0
    last_lng = 0
    out: List[str] = []

    def enc(val: int) -> str:
        v = ~(val << 1) if val < 0 else (val << 1)
        chars: List[str] = []
        while v >= 0x20:
            chars.append(chr((0x20 | (v & 0x1F)) + 63))
            v >>= 5
        chars.append(chr(v + 63))
        return "".join(chars)

    for lat, lng in coords:
        ilat = round(lat * 1e5)
        ilng = round(lng * 1e5)
        out.append(enc(ilat - last_lat))
        out.append(enc(ilng - last_lng))
        last_lat, last_lng = ilat, ilng
    return "".join(out)


def decode_polyline(encoded: str) -> List[Tuple[float, float]]:
    coords: List[Tuple[float, float]] = []
    idx = 0
    lat = 0
    lng = 0
    n = len(encoded)
    while idx < n:
        shift = 0
        res = 0
        while True:
            b = ord(encoded[idx]) - 63
            idx += 1
            res |= (b & 0x1F) << shift
            shift += 5
            if b < 0x20:
                break
        lat += ~(res >> 1) if (res & 1) else (res >> 1)
        shift = 0
        res = 0
        while True:
            b = ord(encoded[idx]) - 63
            idx += 1
            res |= (b & 0x1F) << shift
            shift += 5
            if b < 0x20:
                break
        lng += ~(res >> 1) if (res & 1) else (res >> 1)
        coords.append((lat / 1e5, lng / 1e5))
    return coords


def densify_coords(coords: List[Tuple[float, float]], max_seg_m: float = 25.0) -> List[Tuple[float, float]]:
    if len(coords) < 2:
        return list(coords)
    out = [coords[0]]
    for i in range(1, len(coords)):
        a = coords[i - 1]
        b = coords[i]
        d = haversine_m(a[0], a[1], b[0], b[1])
        if d > max_seg_m:
            steps = int(math.ceil(d / max_seg_m))
            for s in range(1, steps):
                t = s / steps
                out.append((a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t))
        out.append(b)
    return out


def point_in_poly(lat: float, lng: float, ring: List[List[float]]) -> bool:
    inside = False
    n = len(ring)
    j = n - 1
    for i in range(n):
        yi, xi = ring[i][0], ring[i][1]
        yj, xj = ring[j][0], ring[j][1]
        if ((yi > lat) != (yj > lat)) and (lng < (xj - xi) * (lat - yi) / ((yj - yi) or 1e-12) + xi):
            inside = not inside
        j = i
    return inside


def grid_key(lat: float, lng: float, step: float = 0.002) -> Tuple[int, int]:
    return (int(lat / step), int(lng / step))


def surface_bucket(hw: str, surface: str, bridge: str, leisure: str = "") -> Tuple[str, bool]:
    s = (surface or "").lower()
    if leisure == "track" or s in {"tartan", "synthetic", "rubber", "running_track"}:
        return ("track", True if (leisure == "track" or s) else False)
    if s in {"wood", "timber", "boardwalk", "metal_grid"} or (bridge in {"boardwalk", "yes"} and s == "wood"):
        return ("boardwalk", True)
    if s in {"dirt", "earth", "gravel", "fine_gravel", "compacted", "ground", "unpaved", "grass", "mud", "sand", "woodchips"}:
        return ("trail", True)
    if s in {"asphalt", "paved", "concrete", "concrete:plates", "paving_stones", "sett", "cobblestone", "bricks", "bitumen"}:
        return ("paved", True)
    if hw in {"path", "track", "bridleway"}:
        return ("trail", False)
    return ("paved", False)


def check_topological_spur(node_ids: List[int], edges: List[Tuple], max_spur_m: float = 40.0) -> Optional[str]:
    """Detect contiguous exact reverse backtracking (u->v followed by v->u) > max_spur_m deep."""
    stack: List[Tuple[int, int, float]] = []
    back_acc = 0.0
    max_back = 0.0
    max_at: Optional[Tuple[int, int]] = None
    for i, e in enumerate(edges):
        u = node_ids[i]
        v = e[0]
        d = e[1]
        if stack and stack[-1][0] == v and stack[-1][1] == u:
            stack.pop()
            back_acc += d
            if back_acc > max_back:
                max_back = back_acc
                max_at = (u, v)
        else:
            back_acc = 0.0
            stack.append((u, v, d))
    if max_back > max_spur_m and max_at is not None:
        return f"Topological out-and-back spur of {max_back:.1f} m at node {max_at[0]}"
    return None


def check_geometric_spur(coords: List[Tuple[float, float]], max_depth_m: float = 40.0) -> Optional[str]:
    """Detect thin hairpin/parallel-footpath spurs (> max_depth_m deep) even when distinct parallel ways are used."""
    n = len(coords)
    if n < 6:
        return None
    cum = [0.0]
    for i in range(1, n):
        cum.append(cum[-1] + haversine_m(coords[i - 1][0], coords[i - 1][1], coords[i][0], coords[i][1]))
    total = cum[-1]
    if total < 120.0:
        return None

    # Sample roughly every ~10 m so O(N^2) stays super fast (<2 ms/route).
    sampled_idx = [0]
    for i in range(1, n):
        if cum[i] - cum[sampled_idx[-1]] >= 10.0 or i == n - 1:
            sampled_idx.append(i)

    for a_pos in range(len(sampled_idx)):
        i = sampled_idx[a_pos]
        for b_pos in range(a_pos + 2, len(sampled_idx)):
            j = sampled_idx[b_pos]
            sub_len = cum[j] - cum[i]
            if sub_len <= max_depth_m * 2.0:
                continue
            if sub_len > total * 0.45:
                break
            gap = haversine_m(coords[i][0], coords[i][1], coords[j][0], coords[j][1])
            if gap >= 22.0:
                continue
            # Check whether [i..j] is a thin out-and-back corridor vs a legitimate round mini-loop
            mid_target = cum[i] + sub_len * 0.5
            mid_idx = i
            for k in range(i, j + 1):
                if cum[k] >= mid_target:
                    mid_idx = k
                    break
            out_half = coords[i : mid_idx + 1]
            ret_half = coords[mid_idx : j + 1]
            if len(out_half) < 2 or len(ret_half) < 2:
                continue
            dists = []
            for p in out_half:
                best_d = min(
                    dist_point_to_seg_m(p[0], p[1], ret_half[r - 1], ret_half[r])
                    for r in range(1, len(ret_half))
                )
                dists.append(best_d)
            avg_w = sum(dists) / len(dists)
            max_w = max(dists)
            if avg_w < 20.0 and max_w < 34.0:
                tip = coords[mid_idx]
                return (
                    f"Geometric spur ~{sub_len * 0.5:.0f} m deep (avg width {avg_w:.1f} m) "
                    f"near ({tip[0]:.5f},{tip[1]:.5f})"
                )
    return None


def check_doubled_edges(
    node_ids: List[int],
    edges: List[Tuple],
    allowed_shared_m: float = 0.0,
) -> Optional[str]:
    counts: Dict[Tuple[int, int], float] = defaultdict(float)
    edge_len: Dict[Tuple[int, int], float] = {}
    for i, e in enumerate(edges):
        u = node_ids[i]
        v = e[0]
        key = (u, v) if u < v else (v, u)
        counts[key] += 1
        edge_len[key] = e[1]
    repeated_m = sum(edge_len[k] for k, cnt in counts.items() if cnt >= 2)
    limit = max(40.0, allowed_shared_m)
    if repeated_m > limit:
        return f"Doubled undirected segments total {repeated_m:.1f} m (> {limit:.1f} m allowed)"
    return None


def main() -> int:
    if not DB_PATH.exists():
        raise FileNotFoundError(f"Missing {DB_PATH}; run 02_build_osm_index.py first")

    specs = json.loads(SPECS_PATH.read_text(encoding="utf-8"))
    print(f"Loading SQLite index from {DB_PATH} ...")
    conn = sqlite3.connect(DB_PATH)
    cur = conn.cursor()

    node_coords: Dict[int, Tuple[float, float, int, int]] = {}
    node_grid: Dict[Tuple[int, int], List[int]] = defaultdict(list)
    for nid, lat, lng, is_cross, touches_road in cur.execute(
        "SELECT id, lat, lng, is_crossing, touches_road FROM nodes"
    ):
        node_coords[nid] = (lat, lng, is_cross, touches_road)
        node_grid[grid_key(lat, lng)].append(nid)

    # Edge tuple: (v, dist_m, cost, is_cf, path_class, hw, surf, lit, cov, br, tun, fw, name)
    adj: Dict[int, List[Tuple]] = defaultdict(list)
    for row in cur.execute(
        "SELECT u, v, dist_m, cost, is_car_free, path_class, highway, surface, lit, covered, bridge, tunnel, footway, name FROM edges"
    ):
        u, v, dist_m, cost, is_cf, pclass, hw, surf, lit, cov, br, tun, fw, name = row
        adj[u].append((
            v, dist_m, cost, is_cf, pclass or "park", hw or "", surf or "",
            lit or "", cov or "", br or "", tun or "", fw or "", name or "",
        ))

    tracks = []
    for wid, name, surf, perim, clat, clng, cjson in cur.execute(
        "SELECT way_id, name, surface, perimeter_m, center_lat, center_lng, coords_json FROM tracks"
    ):
        tracks.append({
            "way_id": wid,
            "name": name,
            "surface": surf,
            "perimeter_m": perim,
            "center_lat": clat,
            "center_lng": clng,
            "coords": [tuple(p) for p in json.loads(cjson)],
        })

    toilets: List[Tuple[float, float, str]] = []
    waters: List[Tuple[float, float, str]] = []
    mrts: List[Tuple[float, float, str]] = []
    for _, kind, lat, lng, name in cur.execute("SELECT id, kind, lat, lng, name FROM pois"):
        if kind == "toilet":
            toilets.append((lat, lng, name or ""))
        elif kind == "water":
            waters.append((lat, lng, name or ""))
        elif kind == "mrt":
            mrts.append((lat, lng, name or ""))

    restricted = []
    restr_grid: Dict[Tuple[int, int], List[int]] = defaultdict(list)
    RSTEP = 0.005
    for wid, kind, rname, min_lat, max_lat, min_lng, max_lng, cjson in cur.execute(
        "SELECT way_id, kind, name, min_lat, max_lat, min_lng, max_lng, coords_json FROM restricted_polys"
    ):
        ridx = len(restricted)
        ring = json.loads(cjson)
        restricted.append((wid, kind, rname or "", min_lat, max_lat, min_lng, max_lng, ring))
        for gx in range(int(min_lat / RSTEP), int(max_lat / RSTEP) + 1):
            for gy in range(int(min_lng / RSTEP), int(max_lng / RSTEP) + 1):
                restr_grid[(gx, gy)].append(ridx)

    shade_polys = []
    shade_grid: Dict[Tuple[int, int], List[int]] = defaultdict(list)
    SSTEP = 0.005
    for wid, kind, min_lat, max_lat, min_lng, max_lng, cjson in cur.execute(
        "SELECT way_id, kind, min_lat, max_lat, min_lng, max_lng, coords_json FROM shade_polys"
    ):
        sidx = len(shade_polys)
        ring = json.loads(cjson)
        shade_polys.append((wid, kind, min_lat, max_lat, min_lng, max_lng, ring))
        for gx in range(int(min_lat / SSTEP), int(max_lat / SSTEP) + 1):
            for gy in range(int(min_lng / SSTEP), int(max_lng / SSTEP) + 1):
                shade_grid[(gx, gy)].append(sidx)

    conn.close()

    # Giant connected component
    print("Finding giant connected component ...")
    visited_all: Set[int] = set()
    main_comp: Set[int] = set()
    for start_nid in adj:
        if start_nid in visited_all:
            continue
        comp: Set[int] = {start_nid}
        stack = [start_nid]
        visited_all.add(start_nid)
        while stack:
            u = stack.pop()
            for e in adj[u]:
                v = e[0]
                if v not in visited_all:
                    visited_all.add(v)
                    comp.add(v)
                    stack.append(v)
        if len(comp) > len(main_comp):
            main_comp = comp

    node_grid.clear()
    node_degree: Dict[int, int] = {}
    park_degree: Dict[int, int] = {}
    for nid in main_comp:
        lat, lng, _, _ = node_coords[nid]
        node_grid[grid_key(lat, lng)].append(nid)
        nbrs = {e[0] for e in adj[nid] if e[0] in main_comp}
        pnbrs = {e[0] for e in adj[nid] if e[0] in main_comp and e[4] == "park"}
        node_degree[nid] = len(nbrs)
        park_degree[nid] = len(pnbrs)

    print(
        f"Loaded graph: {len(node_coords)} nodes ({len(main_comp)} in main component), "
        f"{len(tracks)} tracks, {len(mrts)} MRTs, {len(restricted)} restricted polys"
    )

    def snap_node(
        lat: float,
        lng: float,
        max_dist_m: float = 500.0,
        prefer_names: Optional[List[str]] = None,
    ) -> int:
        gx, gy = grid_key(lat, lng)
        best_named = (float("inf"), -1)
        best_park = (float("inf"), -1)
        best_thru = (float("inf"), -1)
        best_any = (float("inf"), -1)
        name_pats = [p.lower() for p in (prefer_names or []) if p]

        for dx in range(-3, 4):
            for dy in range(-3, 4):
                for nid in node_grid.get((gx + dx, gy + dy), ()):
                    nlat, nlng, _, _ = node_coords[nid]
                    d = haversine_m(lat, lng, nlat, nlng)
                    if d > max_dist_m:
                        continue
                    deg = node_degree.get(nid, 0)
                    pdeg = park_degree.get(nid, 0)
                    if d < best_any[0]:
                        best_any = (d, nid)
                    if deg >= 2 and d < best_thru[0]:
                        best_thru = (d, nid)
                    if pdeg >= 2 and d < best_park[0]:
                        best_park = (d, nid)
                    if name_pats and deg >= 2 and d <= 180.0 and d < best_named[0]:
                        if any(
                            any(pat in e[12].lower() for pat in name_pats)
                            for e in adj[nid]
                        ):
                            best_named = (d, nid)

        if best_named[1] != -1:
            return best_named[1]
        if best_park[1] != -1 and best_park[0] <= min(max_dist_m, best_any[0] + 110.0):
            return best_park[1]
        if best_thru[1] != -1 and best_thru[0] <= min(max_dist_m, best_any[0] + 120.0):
            return best_thru[1]
        if best_any[1] != -1:
            return best_any[1]
        raise RuntimeError(f"No main-component graph node within {max_dist_m} m of ({lat:.5f}, {lng:.5f})")

    def shortest_path(
        start_nid: int,
        goal_nid: int,
        used_edges: Optional[Set[Tuple[int, int]]] = None,
        prefer_names: Optional[List[str]] = None,
        max_cost: float = 180_000.0,
    ):
        if start_nid == goal_nid:
            return [start_nid], []
        name_pats = [p.lower() for p in (prefer_names or []) if p]
        glat, glng, _, _ = node_coords[goal_nid]
        pq: List[Tuple[float, float, int]] = [(0.0, 0.0, start_nid)]
        g_score: Dict[int, float] = {start_nid: 0.0}
        prev_node: Dict[int, int] = {}
        prev_edge: Dict[int, Tuple] = {}
        visited: Set[int] = set()
        while pq:
            _, cur_g, u = heapq.heappop(pq)
            if u in visited:
                continue
            visited.add(u)
            if u == goal_nid:
                nids = [u]
                edges = []
                while u in prev_node:
                    edges.append(prev_edge[u])
                    u = prev_node[u]
                    nids.append(u)
                nids.reverse()
                edges.reverse()
                return nids, edges
            if cur_g > max_cost:
                break
            for edge in adj.get(u, ()):
                v, edist, ecost = edge[0], edge[1], edge[2]
                if v in visited:
                    continue
                step_cost = ecost
                if name_pats and any(pat in edge[12].lower() for pat in name_pats):
                    step_cost *= 0.65
                if used_edges:
                    ek = (u, v) if u < v else (v, u)
                    if ek in used_edges:
                        step_cost += edist * 120.0
                ng = cur_g + step_cost
                if ng < g_score.get(v, float("inf")):
                    g_score[v] = ng
                    prev_node[v] = u
                    prev_edge[v] = edge
                    vlat, vlng, _, _ = node_coords[v]
                    # Admissible heuristic with 0.65 min multiplier when prefer_names active
                    h_scale = 0.65 if name_pats else 1.0
                    h = haversine_m(vlat, vlng, glat, glng) * h_scale
                    heapq.heappush(pq, (ng + h, ng, v))
        raise RuntimeError(f"No path found between {start_nid} and {goal_nid}")

    def check_restricted_all(
        coords: List[Tuple[float, float]],
        whitelisted_poly_ids: Optional[Set[int]] = None,
    ) -> Tuple[Dict[str, int], Optional[str], List[str]]:
        hits: Dict[str, int] = defaultdict(int)
        first_hit: Optional[str] = None
        wl_notes: List[str] = []
        wl_count = 0
        # Check every vertex AND every edge midpoint
        samples: List[Tuple[float, float]] = []
        for i, p in enumerate(coords):
            samples.append(p)
            if i > 0:
                samples.append(((coords[i - 1][0] + p[0]) * 0.5, (coords[i - 1][1] + p[1]) * 0.5))
        for lat, lng in samples:
            cands = restr_grid.get((int(lat / RSTEP), int(lng / RSTEP)))
            if not cands:
                continue
            for ridx in cands:
                wid, kind, rname, min_lat, max_lat, min_lng, max_lng, ring = restricted[ridx]
                if min_lat <= lat <= max_lat and min_lng <= lng <= max_lng and point_in_poly(lat, lng, ring):
                    if whitelisted_poly_ids and wid in whitelisted_poly_ids:
                        if wid == MACRITCHIE_WHITELIST_POLY_ID:
                            anchor_d = min(haversine_m(lat, lng, a[0], a[1]) for a in MACRITCHIE_WHITELIST_ANCHORS)
                            edge_d = min(
                                dist_point_to_seg_m(lat, lng, (ring[i - 1][0], ring[i - 1][1]), (ring[i][0], ring[i][1]))
                                for i in range(1, len(ring))
                            )
                            if anchor_d <= 120.0 or edge_d <= 15.0:
                                wl_count += 1
                                continue
                            # Deeper than 15 m inside SICC outside connector anchors: fail strictly so fairways remain blocked.
                        else:
                            wl_count += 1
                            continue
                    hits[kind] += 1
                    if first_hit is None:
                        label = f"{kind} '{rname}'" if rname else f"{kind} poly {wid}"
                        first_hit = f"{label} at ({lat:.5f},{lng:.5f})"
        if wl_count > 0:
            wl_notes.append(f"NParks boundary connector ({wl_count} pts on poly {sorted(whitelisted_poly_ids or [])})")
        return dict(hits), first_hit, wl_notes

    def nearest_mrt(lat: float, lng: float) -> Dict[str, object]:
        best = (float("inf"), "Unknown")
        for mlat, mlng, mname in mrts:
            d = haversine_m(lat, lng, mlat, mlng)
            if d < best[0]:
                best = (d, mname)
        return {"name": best[1], "distanceM": int(round(best[0]))}

    def collect_nearby_pois(
        coords: List[Tuple[float, float]],
        source_pois: List[Tuple[float, float, str]],
        max_dist_m: float = 120.0,
        dedup_m: float = 100.0,
    ) -> List[Dict[str, object]]:
        if not coords:
            return []
        min_lat = min(c[0] for c in coords) - 0.002
        max_lat = max(c[0] for c in coords) + 0.002
        min_lng = min(c[1] for c in coords) - 0.002
        max_lng = max(c[1] for c in coords) + 0.002
        cum = [0.0]
        for i in range(1, len(coords)):
            cum.append(cum[-1] + haversine_m(coords[i - 1][0], coords[i - 1][1], coords[i][0], coords[i][1]))
        candidates = []
        for plat, plng, pname in source_pois:
            if not (min_lat <= plat <= max_lat and min_lng <= plng <= max_lng):
                continue
            best_d = float("inf")
            best_along = 0.0
            for i in range(1, len(coords)):
                d = dist_point_to_seg_m(plat, plng, coords[i - 1], coords[i])
                if d < best_d:
                    best_d = d
                    best_along = cum[i - 1]
            if best_d <= max_dist_m:
                candidates.append((best_along, plat, plng, pname))
        candidates.sort(key=lambda x: x[0])
        kept: List[Dict[str, object]] = []
        for along_m, plat, plng, pname in candidates:
            if any(haversine_m(plat, plng, float(k["lat"]), float(k["lng"])) < dedup_m for k in kept):
                continue
            item: Dict[str, object] = {
                "lat": round(plat, 5),
                "lng": round(plng, 5),
                "atKm": round(along_m / 1000.0, 2),
            }
            if pname:
                item["name"] = pname
            kept.append(item)
        return kept[:25]

    dem = GeoTiffDemReader()
    existing_photos_by_id: Dict[str, list] = {}
    if OUT_JSON.exists():
        try:
            for r in json.loads(OUT_JSON.read_text(encoding="utf-8")):
                if r.get("photos"):
                    existing_photos_by_id[r["id"]] = r["photos"]
        except Exception:
            pass

    def compute_elevation(
        coords: List[Tuple[float, float]],
        kind: str,
        elevation_hint: Optional[str] = None,
    ) -> Tuple[str, int, int, List[int]]:
        """Honest 3-state elevation: 'flat', 'hilly' (smoothed + rounded Estimate), or 'unknown' (hidden)."""
        if kind == "track" or elevation_hint == "flat" or len(coords) < 2:
            return "flat", 0, 0, []
        if elevation_hint == "unknown":
            return "unknown", 0, 0, []
        cum = [0.0]
        for i in range(1, len(coords)):
            cum.append(cum[-1] + haversine_m(coords[i - 1][0], coords[i - 1][1], coords[i][0], coords[i][1]))
        total_m = cum[-1]
        if total_m <= 0:
            return "flat", 0, 0, []

        step_m = max(45.0, min(90.0, total_m / 36.0))
        num_samples = max(16, int(total_m / step_m) + 1)
        raw_elevs: List[float] = []
        for k in range(num_samples):
            target = (k / (num_samples - 1)) * total_m
            lat, lng = coords[-1]
            for i in range(1, len(cum)):
                if cum[i] >= target:
                    seg = cum[i] - cum[i - 1]
                    t = (target - cum[i - 1]) / seg if seg > 0 else 0.0
                    lat = coords[i - 1][0] + (coords[i][0] - coords[i - 1][0]) * t
                    lng = coords[i - 1][1] + (coords[i][1] - coords[i - 1][1]) * t
                    break
            raw_elevs.append(dem.sample(lat, lng))

        # 5-point moving average to suppress building/tree spikes in Copernicus DSM
        smooth: List[float] = []
        for i in range(len(raw_elevs)):
            lo = max(0, i - 2)
            hi = min(len(raw_elevs), i + 3)
            smooth.append(sum(raw_elevs[lo:hi]) / (hi - lo))

        elev_range = max(smooth) - min(smooth)
        gain = 0.0
        loss = 0.0
        ref = smooth[0]
        deadband = 4.0
        for e in smooth[1:]:
            diff = e - ref
            if diff >= deadband:
                gain += diff
                ref = e
            elif diff <= -deadband:
                loss += -diff
                ref = e

        if elev_range < 25.0 or gain < 45.0:
            return "unknown", 0, 0, []

        rounded_gain = max(20, int(round(gain / 10.0)) * 10)
        rounded_loss = max(0, int(round(loss / 10.0)) * 10)
        prof_n = min(30, len(smooth))
        profile = [
            int(round(smooth[int(round(i * (len(smooth) - 1) / max(1, prof_n - 1)))]))
            for i in range(prof_n)
        ]
        return "hilly", rounded_gain, rounded_loss, profile

    def compute_shade_pct(coords: List[Tuple[float, float]], covered_len: float, total_len: float) -> float:
        if total_len <= 0:
            return 0.0
        cum = [0.0]
        for i in range(1, len(coords)):
            cum.append(cum[-1] + haversine_m(coords[i - 1][0], coords[i - 1][1], coords[i][0], coords[i][1]))
        total_m = cum[-1]
        steps = max(12, min(80, int(total_len / 60.0)))
        in_shade = 0
        for k in range(steps):
            target = (k / max(1, steps - 1)) * total_m
            lat, lng = coords[-1]
            for i in range(1, len(cum)):
                if cum[i] >= target:
                    seg = cum[i] - cum[i - 1]
                    t = (target - cum[i - 1]) / seg if seg > 0 else 0.0
                    lat = coords[i - 1][0] + (coords[i][0] - coords[i - 1][0]) * t
                    lng = coords[i - 1][1] + (coords[i][1] - coords[i - 1][1]) * t
                    break
            cands = shade_grid.get((int(lat / SSTEP), int(lng / SSTEP)))
            if cands:
                for sidx in cands:
                    _, _, min_lat, max_lat, min_lng, max_lng, ring = shade_polys[sidx]
                    if min_lat <= lat <= max_lat and min_lng <= lng <= max_lng and point_in_poly(lat, lng, ring):
                        in_shade += 1
                        break
        poly_pct = in_shade / steps
        cov_pct = covered_len / total_len
        return min(1.0, max(poly_pct, cov_pct))

    routes_out = []
    comparison_rows = []
    audit_rows = []
    failures = []

    for spec in specs:
        rid = spec["id"]
        kind = spec["kind"]
        prefer_names = spec.get("preferWayNames")
        allowed_shared_m = float(spec.get("allowedSharedStemM", 0.0))
        elevation_hint = spec.get("elevationHint") or ("flat" if spec.get("flatOverride") else None)
        whitelisted_polys = {int(x) for x in spec.get("whitelistedRestrictedPolys", [])}
        print(f"Building {rid} ({kind}) ...")
        try:
            laps = int(spec.get("laps", 1))
            check_coords: List[Tuple[float, float]] = []
            outbound_coords: List[Tuple[float, float]] = []
            raw_coords: List[Tuple[float, float]] = []
            edges_used: List[Tuple] = []
            node_ids_used: List[int] = []
            wl_notes: List[str] = []

            if kind == "track":
                tlat, tlng = spec["trackCenter"]
                best = None
                for tr in tracks:
                    d = haversine_m(tlat, tlng, tr["center_lat"], tr["center_lng"])
                    if best is None or d < best[0]:
                        best = (d, tr)
                if best is None or best[0] > 350.0:
                    raise RuntimeError(f"No 400m OSM track within 350 m of ({tlat},{tlng})")
                tr = best[1]
                raw_coords = list(tr["coords"])
                if raw_coords[0] != raw_coords[-1]:
                    raw_coords.append(raw_coords[0])
                simplified = densify_coords(raw_coords, 25.0)
                if haversine_m(simplified[0][0], simplified[0][1], simplified[-1][0], simplified[-1][1]) > 1.5:
                    raise RuntimeError("Track ring does not close within 1.5 m")
                encoded = encode_polyline(simplified)
                decoded = decode_polyline(encoded)
                max_gap = max(
                    haversine_m(decoded[i - 1][0], decoded[i - 1][1], decoded[i][0], decoded[i][1])
                    for i in range(1, len(decoded))
                )
                if max_gap > 60.0:
                    raise RuntimeError(f"Track jump gap of {max_gap:.1f} m detected on encoded polyline")
                ring_m = polyline_length_m(decoded)
                dist_km = round((ring_m * laps) / 1000.0, 2)
                car_free_pct = 100
                roadside_pct = 0
                road_pct = 0
                crossings = 0
                surface_mix = {"pavedPct": 0, "trailPct": 0, "trackPct": 100, "boardwalkPct": 0, "basis": "data", "taggedPct": 100}
                primary_surface = "track"
                lit_pct = None
                lit_tagged_share = 0.0
                covered_len = 0.0
                total_len = ring_m
                check_coords = decoded
                restr_hits, restr_err, wl_notes = check_restricted_all(decoded, whitelisted_polys)
                if restr_err:
                    raise RuntimeError(f"Crosses restricted polygon: {restr_err}")
            else:
                wps = spec["waypoints"]
                snapped = [snap_node(wp[0], wp[1], prefer_names=prefer_names) for wp in wps]
                used_edges: Set[Tuple[int, int]] = set()

                for i in range(1, len(snapped)):
                    nids, edges = shortest_path(
                        snapped[i - 1],
                        snapped[i],
                        used_edges=used_edges,
                        prefer_names=prefer_names,
                    )
                    if not node_ids_used:
                        node_ids_used.extend(nids)
                    else:
                        node_ids_used.extend(nids[1:])
                    edges_used.extend(edges)
                    for k in range(len(edges)):
                        u, v = nids[k], edges[k][0]
                        used_edges.add((u, v) if u < v else (v, u))

                if kind == "loop":
                    nids, edges = shortest_path(
                        snapped[-1],
                        snapped[0],
                        used_edges=used_edges,
                        prefer_names=prefer_names,
                    )
                    node_ids_used.extend(nids[1:])
                    edges_used.extend(edges)

                raw_coords = [(node_coords[n][0], node_coords[n][1]) for n in node_ids_used]

                if kind == "out_and_back":
                    target_km = spec.get("targetDistanceKm")
                    if target_km:
                        half_m = (target_km * 1000.0) / 2.0
                        acc_m = 0.0
                        cut_coords = [raw_coords[0]]
                        cut_edges = []
                        cut_nodes = [node_ids_used[0]]
                        for i, e in enumerate(edges_used):
                            seg_m = e[1]
                            if acc_m + seg_m >= half_m:
                                rem = half_m - acc_m
                                frac = max(0.0, min(1.0, rem / seg_m)) if seg_m > 0 else 0.0
                                lat_m = raw_coords[i][0] + (raw_coords[i + 1][0] - raw_coords[i][0]) * frac
                                lng_m = raw_coords[i][1] + (raw_coords[i + 1][1] - raw_coords[i][1]) * frac
                                cut_coords.append((lat_m, lng_m))
                                cut_edges.append(e)
                                break
                            acc_m += seg_m
                            cut_coords.append(raw_coords[i + 1])
                            cut_nodes.append(node_ids_used[i + 1])
                            cut_edges.append(e)
                        outbound_coords = cut_coords
                        outbound_nodes = cut_nodes
                        outbound_edges = cut_edges
                    else:
                        outbound_coords = raw_coords
                        outbound_nodes = node_ids_used
                        outbound_edges = edges_used

                    # Check outbound half for spurs, doubled edges & restricted areas BEFORE mirroring
                    topo_err = check_topological_spur(outbound_nodes, outbound_edges, 40.0)
                    if topo_err:
                        raise RuntimeError(topo_err)
                    dup_err = check_doubled_edges(outbound_nodes, outbound_edges, allowed_shared_m)
                    if dup_err:
                        raise RuntimeError(dup_err)
                    geo_err = check_geometric_spur(outbound_coords, 40.0)
                    if geo_err:
                        raise RuntimeError(geo_err)

                    # Simplify & densify outbound half FIRST, then exact mirror!
                    out_simp = densify_coords(rdp_simplify(outbound_coords, 5.0), 25.0)
                    simplified = out_simp + list(reversed(out_simp[:-1]))
                    raw_coords = outbound_coords + list(reversed(outbound_coords[:-1]))
                    edges_used = outbound_edges + list(reversed(outbound_edges))
                    node_ids_used = outbound_nodes + list(reversed(outbound_nodes[:-1]))
                    assert simplified[0] == simplified[-1], "Out-and-back mirror failed"
                else:
                    # Loop or one-way hard checks
                    topo_err = check_topological_spur(node_ids_used, edges_used, 40.0)
                    if topo_err:
                        raise RuntimeError(topo_err)
                    dup_err = check_doubled_edges(node_ids_used, edges_used, allowed_shared_m)
                    if dup_err:
                        raise RuntimeError(dup_err)
                    geo_err = check_geometric_spur(raw_coords, 40.0)
                    if geo_err:
                        raise RuntimeError(geo_err)
                    simplified = densify_coords(rdp_simplify(raw_coords, 5.0), 25.0)
                    if kind == "loop":
                        close_m = haversine_m(simplified[0][0], simplified[0][1], simplified[-1][0], simplified[-1][1])
                        if close_m > 1.5:
                            raise RuntimeError(f"Loop does not close (start-finish gap {close_m:.1f} m)")

                encoded = encode_polyline(simplified)
                decoded = decode_polyline(encoded)
                total_len = polyline_length_m(decoded)
                # Compute distance strictly from the final encoded line!
                dist_km = round(total_len / 1000.0, 2)
                check_coords = decoded

                # Hard check: no unindexed jump > 60 m on final encoded polyline
                max_gap = max(
                    haversine_m(decoded[i - 1][0], decoded[i - 1][1], decoded[i][0], decoded[i][1])
                    for i in range(1, len(decoded))
                )
                if max_gap > 60.0:
                    raise RuntimeError(f"Jump gap of {max_gap:.1f} m detected on encoded polyline")

                # Hard check: ALL restricted polygons (military, aeroway, golf, marina, private)
                restr_hits, restr_err, wl_notes = check_restricted_all(decoded, whitelisted_polys)
                if restr_err:
                    raise RuntimeError(f"Crosses restricted polygon: {restr_err}")

                # Honest path class shares from traversed OSM edges
                park_len = 0.0
                roadside_len = 0.0
                road_len = 0.0
                surf_len = {"paved": 0.0, "trail": 0.0, "track": 0.0, "boardwalk": 0.0}
                surf_tagged_len = 0.0
                lit_yes_len = 0.0
                lit_tagged_len = 0.0
                covered_len = 0.0
                edge_total = 0.0
                crossing_pts: List[Tuple[float, float]] = []

                prev_class: Optional[str] = None
                for i, e in enumerate(edges_used):
                    _, d_m, _, _, pclass, hw, surf, lit, cov, br, tun, fw, _ = e
                    edge_total += d_m
                    if pclass == "park":
                        park_len += d_m
                    elif pclass == "roadside":
                        roadside_len += d_m
                    else:
                        road_len += d_m

                    bkt, is_tagged = surface_bucket(hw, surf, br)
                    surf_len[bkt] += d_m
                    if is_tagged:
                        surf_tagged_len += d_m
                    if lit in {"yes", "24/7", "sunset-sunrise"}:
                        lit_yes_len += d_m
                        lit_tagged_len += d_m
                    elif lit == "no":
                        lit_tagged_len += d_m
                    if cov in {"yes", "roof"}:
                        covered_len += d_m

                    pt = raw_coords[min(i, len(raw_coords) - 1)]
                    separated = br in {"yes", "viaduct"} or tun in {"yes", "culvert"}
                    if fw == "crossing" or pclass == "crossing":
                        crossing_pts.append(pt)
                    elif prev_class is not None and prev_class != pclass and "road" in {prev_class, pclass}:
                        crossing_pts.append(pt)
                    elif not separated and i < len(node_ids_used):
                        nid = node_ids_used[i]
                        nlat, nlng, is_cross, touches_road = node_coords[nid]
                        if is_cross or (touches_road and pclass in {"park", "roadside"}):
                            crossing_pts.append((nlat, nlng))
                    prev_class = pclass

                # Deduplicate crossings within 30 m (count outbound ×2 for out_and_back honesty)
                if kind == "out_and_back":
                    half_n = len(crossing_pts) // 2
                    dedup_half: List[Tuple[float, float]] = []
                    for lat, lng in crossing_pts[: max(1, half_n) if crossing_pts else 0]:
                        if not any(haversine_m(lat, lng, a, b) < 30.0 for a, b in dedup_half):
                            dedup_half.append((lat, lng))
                    crossings = len(dedup_half) * 2
                else:
                    dedup_cross: List[Tuple[float, float]] = []
                    for lat, lng in crossing_pts:
                        if not any(haversine_m(lat, lng, a, b) < 30.0 for a, b in dedup_cross):
                            dedup_cross.append((lat, lng))
                    crossings = len(dedup_cross)

                denom = max(1.0, edge_total)
                car_free_pct = int(round((park_len / denom) * 100))
                roadside_pct = int(round((roadside_len / denom) * 100))
                road_pct = max(0, 100 - car_free_pct - roadside_pct)
                if car_free_pct + roadside_pct + road_pct > 100:
                    # Keep sum exact
                    roadside_pct = max(0, 100 - car_free_pct - road_pct)

                tagged_pct = int(round((surf_tagged_len / denom) * 100))
                paved_pct = int(round((surf_len["paved"] / denom) * 100))
                trail_pct = int(round((surf_len["trail"] / denom) * 100))
                track_pct = int(round((surf_len["track"] / denom) * 100))
                boardwalk_pct = int(round((surf_len["boardwalk"] / denom) * 100))
                s_total = paved_pct + trail_pct + track_pct + boardwalk_pct
                if s_total != 100:
                    dominant_key = max(surf_len, key=lambda k: surf_len[k])
                    if dominant_key == "paved":
                        paved_pct += 100 - s_total
                    elif dominant_key == "trail":
                        trail_pct += 100 - s_total
                    elif dominant_key == "track":
                        track_pct += 100 - s_total
                    else:
                        boardwalk_pct += 100 - s_total

                surface_mix = {
                    "pavedPct": paved_pct,
                    "trailPct": trail_pct,
                    "trackPct": track_pct,
                    "boardwalkPct": boardwalk_pct,
                    "basis": "data" if tagged_pct >= 60 else "estimate",
                    "taggedPct": tagged_pct,
                }
                primary_surface = max(surf_len, key=lambda k: surf_len[k])
                lit_tagged_share = lit_tagged_len / denom
                lit_pct = int(round((lit_yes_len / lit_tagged_len) * 100)) if lit_tagged_share >= 0.65 else None

            audit_rows.append((rid, restr_hits, wl_notes))

            # Published distance verification strictly against decoded final dist_km
            pub_km = spec.get("publishedDistanceKm")
            if pub_km is not None:
                diff_pct = ((dist_km - pub_km) / pub_km) * 100.0
                comparison_rows.append((spec["name"], dist_km, pub_km, f"{diff_pct:+.1f}%", spec.get("publishedSource", "")))
                if abs(diff_pct) > 3.0 and os.environ.get("ALLOW_DRAFT") != "1":
                    raise RuntimeError(f"Distance {dist_km:.2f} km differs from published {pub_km:.2f} km by {diff_pct:+.1f}% (> 3%)")

            # Honest 3-state elevation (flat / hilly Estimate / unknown hidden)
            elev_display, elev_gain, elev_loss, elev_profile = compute_elevation(check_coords, kind, elevation_hint)
            is_flat = elev_display == "flat"

            # Shade (data ONLY when >= 65% under OSM forest/wood/nature_reserve or covered)
            shade_frac = compute_shade_pct(check_coords, covered_len, total_len) if kind != "track" else 0.0
            if kind == "track":
                shade_obj = {"level": "low", "basis": "estimate", "note": "Open stadium oval with almost no shade."}
            elif shade_frac >= 0.65:
                shade_obj = {"level": "high", "basis": "data", "note": "Over 65% inside mapped forest, reserve or covered paths."}
            elif spec.get("shadeEstimate") == "high":
                shade_obj = {"level": "high", "basis": "estimate", "note": spec.get("shadeNote", "Good tree cover on most stretches.")}
            elif shade_frac >= 0.25 or spec.get("shadeEstimate") == "moderate":
                shade_obj = {"level": "moderate", "basis": "estimate", "note": spec.get("shadeNote", "Mix of shaded trees and open stretches.")}
            else:
                shade_obj = {"level": "low", "basis": "estimate", "note": spec.get("shadeNote", "Open waterfront or park path with little shade.")}

            # Lighting (data ONLY when >= 65% tagged lit/unlit on OSM)
            if lit_pct is not None:
                lit_at_night = lit_pct >= 65
                lighting_obj = {
                    "litAtNight": lit_at_night,
                    "litPct": lit_pct,
                    "basis": "data",
                    "note": f"About {lit_pct}% of the route is tagged lit on OpenStreetMap." if lit_at_night else f"Only about {lit_pct}% is tagged lit. Bring a light after dusk.",
                }
            else:
                lit_at_night = bool(spec.get("litAtNightEstimate", False))
                lighting_obj = {
                    "litAtNight": lit_at_night,
                    "litPct": None,
                    "basis": "estimate",
                    "note": spec.get("litNote", "Usually lit in the evenings along main park paths." if lit_at_night else "Unlit or dim in parts after dark. Best in daylight."),
                }

            route_toilets = collect_nearby_pois(check_coords, toilets, max_dist_m=120.0, dedup_m=100.0)
            route_water = collect_nearby_pois(check_coords, waters, max_dist_m=120.0, dedup_m=100.0)
            mrt_info = nearest_mrt(check_coords[0][0], check_coords[0][1])

            out = {
                "id": rid,
                "name": spec["name"],
                "area": spec["area"],
                "kind": kind,
                "distanceKm": dist_km,
                "start": {"lat": check_coords[0][0], "lng": check_coords[0][1]},
                "finish": {"lat": check_coords[-1][0], "lng": check_coords[-1][1]},
                "startName": spec["startName"],
                "nearestMrt": mrt_info,
                "encodedPolyline": encoded,
                "elevationGainM": elev_gain,
                "elevationLossM": elev_loss,
                "elevationProfileM": elev_profile,
                "elevationBasis": "estimate",
                "elevationDisplay": elev_display,
                "isFlat": is_flat,
                "primarySurface": primary_surface,
                "suitability": {
                    "carFreePct": car_free_pct,
                    "roadsidePct": roadside_pct,
                    "roadPct": road_pct,
                    "carFreeBasis": "data",
                    "roadCrossings": crossings,
                    "roadCrossingsBasis": "data",
                    "surfaceMix": surface_mix,
                    "lighting": lighting_obj,
                    "shade": shade_obj,
                    "crowds": {
                        "level": spec.get("crowdLevel", "moderate"),
                        "basis": "estimate",
                        "note": spec.get("crowdNote", "Busier on weekend mornings and after 6 pm."),
                    },
                    "toiletsCount": len(route_toilets),
                    "toilets": route_toilets,
                    "toiletsBasis": "data",
                    "waterCount": len(route_water),
                    "waterPoints": route_water,
                    "waterBasis": "data",
                },
                "description": spec["description"],
                "whoItSuits": spec["whoItSuits"],
                "bestTimes": spec["bestTimes"],
                "photos": existing_photos_by_id.get(rid, []),
                "sources": ["OpenStreetMap (ODbL 1.0)"] + (["Copernicus DEM GLO-30 (surface estimate)"] if elev_display == "hilly" else []),
            }
            if pub_km is not None:
                out["publishedDistanceKm"] = pub_km
                out["publishedSource"] = spec.get("publishedSource", "Published reference")
                out["sources"].append(out["publishedSource"])
            if laps > 1:
                out["laps"] = laps

            routes_out.append(out)
            elev_lbl = "flat" if elev_display == "flat" else (f"~+{elev_gain}m" if elev_display == "hilly" else "hidden")
            print(
                f"  OK {rid}: {dist_km:.2f} km, park={car_free_pct}% side={roadside_pct}% road={road_pct}%, "
                f"elev={elev_lbl}, xings={crossings}, mrt={mrt_info['name']}({mrt_info['distanceM']}m), pts={len(check_coords)}"
            )
        except Exception as exc:
            failures.append((rid, str(exc)))
            print(f"  FAIL {rid}: {exc}")

    dem.close()

    OUT_DIR.mkdir(parents=True, exist_ok=True)
    rmd = [
        "# Restricted polygon audit",
        "",
        "| Route | Military | Aeroway | Golf | Marina | Private | Notes |",
        "|---|---:|---:|---:|---:|---:|---|",
    ]
    for rid, hits, notes in audit_rows:
        rmd.append(
            f"| {rid} | {hits.get('military', 0)} | {hits.get('aeroway', 0)} | "
            f"{hits.get('golf', 0)} | {hits.get('marina', 0)} | {hits.get('private', 0)} | {'; '.join(notes)} |"
        )
    RESTRICTED_MD.write_text("\n".join(rmd) + "\n", encoding="utf-8")

    if failures:
        print(f"\nFAILURES ({len(failures)}/{len(specs)}):")
        for rid, msg in failures:
            print(f"  - {rid}: {msg}")
        return 1

    OUT_JSON.parent.mkdir(parents=True, exist_ok=True)
    payload = json.dumps(routes_out, ensure_ascii=False, separators=(",", ":"))
    OUT_JSON.write_text(payload, encoding="utf-8")
    size_kb = len(payload.encode("utf-8")) / 1024.0
    print(f"\nWROTE {len(routes_out)} routes to {OUT_JSON} ({size_kb:.1f} KB)")
    if size_kb >= 400.0:
        print(f"ERROR: routes.generated.json exceeds 400 KB budget ({size_kb:.1f} KB)")
        return 1

    md_lines = [
        "# Published distance comparison",
        "",
        "| Route | Computed (km) | Published (km) | Diff | Source |",
        "|---|---:|---:|---:|---|",
    ]
    for nm, ckm, pkm, diff, src in comparison_rows:
        md_lines.append(f"| {nm} | {ckm:.2f} | {pkm:.2f} | {diff} | {src} |")
    COMPARISON_MD.write_text("\n".join(md_lines) + "\n", encoding="utf-8")
    print("\n" + "\n".join(md_lines))
    return 0


if __name__ == "__main__":
    sys.exit(main())

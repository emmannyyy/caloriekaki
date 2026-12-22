#!/usr/bin/env python3
"""Render OneMap Grey verification previews and contact sheets for every route."""

from __future__ import annotations

import json
import math
import os
import sys
import time
from io import BytesIO
from pathlib import Path
from typing import Dict, List, Tuple

import requests
from PIL import Image, ImageDraw, ImageFont

REPO_ROOT = Path(__file__).resolve().parents[2]
ROUTES_JSON = REPO_ROOT / "src/features/running/data/routes.generated.json"
CACHE_DIR = Path(os.environ.get("ROUTE_CACHE_DIR", "/Volumes/Regular Files/Repos/caloriekaki-routes/cache")) / "tiles"
PREVIEWS_DIR = Path(os.environ.get("ROUTE_OUT_DIR", "/Volumes/Regular Files/Repos/caloriekaki-routes")) / "previews"
SHEETS_DIR = REPO_ROOT / "docs/screenshots/running"

TILE_URL = "https://www.onemap.gov.sg/maps/tiles/Grey/{z}/{x}/{y}.png"
HEADERS = {"User-Agent": "SG-Route-Library-Builder/1.0 (https://www.onemap.gov.sg; open-data)"}


def decode_polyline(encoded: str) -> List[Tuple[float, float]]:
    coords: List[Tuple[float, float]] = []
    idx = lat = lng = 0
    while idx < len(encoded):
        shift = result = 0
        while True:
            b = ord(encoded[idx]) - 63
            idx += 1
            result |= (b & 0x1F) << shift
            shift += 5
            if b < 0x20:
                break
        lat += ~(result >> 1) if (result & 1) else (result >> 1)
        shift = result = 0
        while True:
            b = ord(encoded[idx]) - 63
            idx += 1
            result |= (b & 0x1F) << shift
            shift += 5
            if b < 0x20:
                break
        lng += ~(result >> 1) if (result & 1) else (result >> 1)
        coords.append((lat / 1e5, lng / 1e5))
    return coords


def latlng_to_px(lat: float, lng: float, z: int) -> Tuple[float, float]:
    n = 2 ** z
    x = (lng + 180.0) / 360.0 * n * 256.0
    lat_r = math.radians(lat)
    y = (1.0 - math.log(math.tan(lat_r) + 1.0 / math.cos(lat_r)) / math.pi) / 2.0 * n * 256.0
    return x, y


def fetch_tile(z: int, x: int, y: int) -> Image.Image:
    CACHE_DIR.mkdir(parents=True, exist_ok=True)
    path = CACHE_DIR / f"{z}_{x}_{y}.png"
    if path.exists() and path.stat().st_size > 200:
        return Image.open(path).convert("RGB")
    url = TILE_URL.format(z=z, x=x, y=y)
    resp = requests.get(url, headers=HEADERS, timeout=15)
    resp.raise_for_status()
    path.write_bytes(resp.content)
    time.sleep(0.08)
    return Image.open(BytesIO(resp.content)).convert("RGB")


def load_font(size: int):
    for fp in [
        "/System/Library/Fonts/Helvetica.ttc",
        "/System/Library/Fonts/Supplemental/Arial.ttf",
    ]:
        if Path(fp).exists():
            try:
                return ImageFont.truetype(fp, size)
            except Exception:
                pass
    return ImageFont.load_default()


def render_route_card(route: dict, width: int = 600, height: int = 450) -> Image.Image:
    coords = decode_polyline(route["encodedPolyline"])
    min_lat = min(c[0] for c in coords)
    max_lat = max(c[0] for c in coords)
    min_lng = min(c[1] for c in coords)
    max_lng = max(c[1] for c in coords)
    c_lat = (min_lat + max_lat) / 2.0
    c_lng = (min_lng + max_lng) / 2.0

    map_h = height - 56
    # Choose highest zoom that fits route inside width x map_h with padding
    chosen_z = 13
    for z in range(18, 10, -1):
        x1, y1 = latlng_to_px(max_lat, min_lng, z)
        x2, y2 = latlng_to_px(min_lat, max_lng, z)
        if abs(x2 - x1) <= width - 84 and abs(y2 - y1) <= map_h - 84:
            chosen_z = z
            break

    cx, cy = latlng_to_px(c_lat, c_lng, chosen_z)
    left_px = cx - width / 2.0
    top_px = cy - map_h / 2.0

    tx0 = int(left_px // 256)
    ty0 = int(top_px // 256)
    tx1 = int((left_px + width) // 256)
    ty1 = int((top_px + map_h) // 256)

    canvas = Image.new("RGB", (width, height), (245, 242, 236))
    for tx in range(tx0, tx1 + 1):
        for ty in range(ty0, ty1 + 1):
            try:
                tile = fetch_tile(chosen_z, tx, ty)
                canvas.paste(tile, (int(tx * 256 - left_px), int(ty * 256 - top_px)))
            except Exception:
                pass

    draw = ImageDraw.Draw(canvas)
    pts = [(latlng_to_px(lat, lng, chosen_z)[0] - left_px, latlng_to_px(lat, lng, chosen_z)[1] - top_px) for lat, lng in coords]

    # Route line with white halo
    if len(pts) >= 2:
        draw.line(pts, fill=(255, 255, 255), width=8, joint="curve")
        draw.line(pts, fill=(224, 82, 36), width=4, joint="curve")

    # Toilets (teal) & water (blue)
    for t in route["suitability"].get("toilets", [])[:15]:
        x, y = latlng_to_px(t["lat"], t["lng"], chosen_z)
        x -= left_px
        y -= top_px
        draw.ellipse((x - 4, y - 4, x + 4, y + 4), fill=(15, 118, 110), outline=(255, 255, 255), width=1)
    for w in route["suitability"].get("waterPoints", [])[:15]:
        x, y = latlng_to_px(w["lat"], w["lng"], chosen_z)
        x -= left_px
        y -= top_px
        draw.ellipse((x - 4, y - 4, x + 4, y + 4), fill=(29, 78, 216), outline=(255, 255, 255), width=1)

    # Start (green circle) & Finish (dark square if not loop/track)
    sx, sy = pts[0]
    draw.ellipse((sx - 7, sy - 7, sx + 7, sy + 7), fill=(22, 128, 60), outline=(255, 255, 255), width=2)
    if route["kind"] not in ("loop", "track"):
        fx, fy = pts[-1]
        draw.rectangle((fx - 6, fy - 6, fx + 6, fy + 6), fill=(20, 19, 17), outline=(255, 255, 255), width=2)

    # Bottom banner
    draw.rectangle((0, map_h, width, height), fill=(255, 255, 255))
    draw.line((0, map_h, width, map_h), fill=(234, 229, 220), width=1)
    font_title = load_font(18)
    font_meta = load_font(13)
    pub = route.get("publishedDistanceKm")
    pub_txt = f" (pub {pub:.1f} km)" if pub else ""
    draw.text((14, map_h + 8), f"{route['name']}  ·  {route['distanceKm']:.2f} km{pub_txt}", fill=(20, 19, 17), font=font_title)
    elev_display = route.get("elevationDisplay") or ("flat" if route.get("isFlat") else "hilly")
    meta_parts = [
        route["area"].title(),
        route["kind"].replace("_", " "),
        f"{route['suitability']['carFreePct']}% park/PCN",
    ]
    if elev_display == "flat":
        meta_parts.append("flat")
    elif elev_display == "hilly" and route.get("elevationGainM", 0) > 0:
        meta_parts.append(f"~+{route['elevationGainM']}m")
    meta_parts.append(f"z{chosen_z}")
    draw.text(
        (14, map_h + 32),
        " · ".join(meta_parts),
        fill=(87, 83, 78),
        font=font_meta,
    )
    return canvas


def main() -> int:
    routes = json.loads(ROUTES_JSON.read_text(encoding="utf-8"))
    PREVIEWS_DIR.mkdir(parents=True, exist_ok=True)
    SHEETS_DIR.mkdir(parents=True, exist_ok=True)
    # Remove old contact sheets first
    for old in SHEETS_DIR.glob("routes-contact-sheet-*.png"):
        old.unlink()

    cards: List[Image.Image] = []
    for idx, route in enumerate(routes, 1):
        print(f"Rendering [{idx}/{len(routes)}] {route['id']} ...")
        card = render_route_card(route)
        card.save(PREVIEWS_DIR / f"{route['id']}.png")
        cards.append(card)

    # Assemble readable 3 x 4 contact sheets (1800 x 1800 each)
    per_sheet = 12
    cols, rows = 3, 4
    cw, ch = 600, 450
    for s_idx in range(0, len(cards), per_sheet):
        chunk = cards[s_idx : s_idx + per_sheet]
        sheet = Image.new("RGB", (cols * cw, rows * ch), (252, 250, 247))
        for i, img in enumerate(chunk):
            r = i // cols
            c = i % cols
            sheet.paste(img, (c * cw, r * ch))
        sheet_num = s_idx // per_sheet + 1
        out_path = SHEETS_DIR / f"routes-contact-sheet-{sheet_num}.png"
        sheet.save(out_path, optimize=True)
        print(f"SAVED {out_path} ({out_path.stat().st_size / 1024:.0f} KB)")
    return 0


if __name__ == "__main__":
    sys.exit(main())

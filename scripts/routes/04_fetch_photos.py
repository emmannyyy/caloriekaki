#!/usr/bin/env python3
"""Fetch openly licensed Wikimedia Commons photos for each route and resize to WebP."""

from __future__ import annotations

import json
import os
import re
import subprocess
import sys
import time
from io import BytesIO
from pathlib import Path
from typing import Dict, List, Optional, Tuple

import requests
from PIL import Image, ImageDraw, ImageFont

REPO_ROOT = Path(__file__).resolve().parents[2]
ROUTES_JSON = REPO_ROOT / "src/features/running/data/routes.generated.json"
SPECS_JSON = Path(__file__).resolve().parent / "route_specs.json"
ASSETS_DIR = REPO_ROOT / "assets/routes"
PHOTOS_TS = REPO_ROOT / "src/features/running/data/routePhotos.generated.ts"
OUT_ROOT = Path(os.environ.get("ROUTE_OUT_DIR", "/Volumes/Regular Files/Repos/caloriekaki-routes"))
RAW_CACHE = OUT_ROOT / "cache/photos_raw"

API_URL = "https://commons.wikimedia.org/w/api.php"
HEADERS = {"User-Agent": "SG-Route-Library-Builder/1.0 (https://commons.wikimedia.org; open-data)"}

ALLOWED_LICENCE_RE = re.compile(
    r"^(cc0|cc\s+by(-sa)?(\s+\d(\.\d)?)?|public\s+domain|pd[-\s]|pdm)", re.I
)
BAD_LICENCE_RE = re.compile(r"\b(nc|nd|non-commercial|noderivs|fair\s*use|copyrighted)\b", re.I)
BAD_TITLE_RE = re.compile(
    r"(map|logo|icon|sign|diagram|plan|chart|mrt|bus\s+station|timetable|poster|plaque|"
    r"crab|bird|spider|insect|flower|butterfly|moth|bug|beetle|frog|lizard|snake|fish|"
    r"monkey|macaque|otter|cat|dog|squirrel|fungus|mushroom|plant|leaf|bark|seed|fruit|"
    r"inaturalist|portrait|selfie|construction|demolition|interior|toilet|restroom|menu|"
    r"food|dish|plate|carpark|parking|bicycle\s+rack|entrance\s+sign|banner|brochure|"
    r"statue|sculpture|grave|tomb|cemetery|coat\s+of\s+arms|flag|emblem|ticket|stamp|"
    r"osm|capture|screenshot|rally|election|political|campaign|speech)",
    re.I,
)
MAX_WEBP_BYTES = 88 * 1024
MAX_TOTAL_BYTES = 4_600_000


def strip_html(text: str) -> str:
    clean = re.sub(r"<[^>]+>", " ", text or "")
    clean = re.sub(r"\s+", " ", clean).strip()
    return clean


def _parse_pages(pages: List[dict], skip_title_filter: bool = False) -> List[dict]:
    out = []
    for p in pages:
        title = p.get("title", "")
        if not title.startswith("File:"):
            continue
        if not skip_title_filter and BAD_TITLE_RE.search(title):
            continue
        info_list = p.get("imageinfo") or []
        if not info_list:
            continue
        info = info_list[0]
        mime = info.get("mime", "")
        if mime not in {"image/jpeg", "image/png", "image/webp"}:
            continue
        w = int(info.get("width") or 0)
        h = int(info.get("height") or 0)
        if w < 900 or h < 500 or w <= h * 1.08:
            continue
        if w / max(1, h) > 2.4:
            continue
        meta = info.get("extmetadata") or {}
        lic = strip_html((meta.get("LicenseShortName") or {}).get("value", ""))
        if not lic or BAD_LICENCE_RE.search(lic) or not ALLOWED_LICENCE_RE.search(lic):
            continue
        author = strip_html((meta.get("Artist") or {}).get("value", ""))
        if not author:
            author = strip_html((meta.get("Credit") or {}).get("value", ""))
        if not author or len(author) < 2:
            continue
        # Clean overly long Wikimedia credit lines
        author = author.split(" - ")[0][:60].strip()
        lic_url = strip_html((meta.get("LicenseUrl") or {}).get("value", ""))
        src_url = info.get("descriptionurl", "")
        dl_url = info.get("thumburl") or info.get("url", "")
        if not src_url or not dl_url:
            continue
        # Prefer clean landscape 3:2 / 16:9 scenic frames
        ratio = w / h
        score = 100.0 - abs(ratio - 1.5) * 30.0
        if "CC0" in lic.upper() or "PUBLIC DOMAIN" in lic.upper():
            score += 5.0
        if re.search(r"(view|promenade|park|bridge|boardwalk|reservoir|trail|waterway|beach|skyline|garden|track)", title, re.I):
            score += 18.0
        if re.search(r"(202[0-6]|201[89])", title):
            score += 6.0
        out.append({
            "title": title,
            "pageid": p.get("pageid"),
            "dl_url": dl_url,
            "src_url": src_url,
            "author": author,
            "licence": lic,
            "licence_url": lic_url or "https://creativecommons.org/licenses/",
            "width": w,
            "height": h,
            "score": score,
        })
    out.sort(key=lambda x: -x["score"])
    return out


def fetch_explicit_files(titles: List[str]) -> List[dict]:
    if not titles:
        return []
    params = {
        "action": "query",
        "titles": "|".join(titles),
        "prop": "imageinfo",
        "iiprop": "url|size|mime|extmetadata",
        "iiurlwidth": "1280",
        "format": "json",
    }
    try:
        resp = requests.get(API_URL, params=params, headers=HEADERS, timeout=20)
        resp.raise_for_status()
        data = resp.json()
    except Exception as exc:
        print(f"    WARN explicit files {titles}: {exc}")
        return []
    pages = list((data.get("query") or {}).get("pages", {}).values())
    parsed = _parse_pages(pages, skip_title_filter=True)
    # Preserve order specified in route_specs.json
    order = {t.replace("_", " ").lower(): idx for idx, t in enumerate(titles)}
    parsed.sort(key=lambda x: order.get(x["title"].replace("_", " ").lower(), 999))
    return parsed


def fetch_category_candidates(category: str, limit: int = 35) -> List[dict]:
    params = {
        "action": "query",
        "generator": "categorymembers",
        "gcmtitle": category,
        "gcmtype": "file",
        "gcmlimit": str(limit),
        "prop": "imageinfo",
        "iiprop": "url|size|mime|extmetadata",
        "iiurlwidth": "1280",
        "format": "json",
    }
    try:
        resp = requests.get(API_URL, params=params, headers=HEADERS, timeout=20)
        resp.raise_for_status()
        data = resp.json()
    except Exception as exc:
        print(f"    WARN category {category}: {exc}")
        return []
    pages = list((data.get("query") or {}).get("pages", {}).values())
    return _parse_pages(pages)


def encode_webp_under_limit(img: Image.Image, dest_path: Path, max_bytes: int = MAX_WEBP_BYTES) -> int:
    if img.mode not in ("RGB", "RGBA"):
        img = img.convert("RGB")
    if img.mode == "RGBA":
        bg = Image.new("RGB", img.size, (255, 255, 255))
        bg.paste(img, mask=img.split()[-1])
        img = bg

    tmp_png = RAW_CACHE / (dest_path.stem + ".tmp.png")
    target_bytes = max_bytes - 4096
    for target_w in (1000, 900, 800):
        ratio = target_w / img.width if img.width > target_w else 1.0
        resized = img.resize((int(round(img.width * ratio)), int(round(img.height * ratio))), Image.Resampling.LANCZOS)
        resized.save(tmp_png, format="PNG")
        if target_w == 1000:
            subprocess.run(
                ["/opt/homebrew/bin/cwebp", "-quiet", "-q", "76", "-m", "4", str(tmp_png), "-o", str(dest_path)],
                check=True,
            )
            sz = dest_path.stat().st_size
            if sz <= max_bytes:
                tmp_png.unlink(missing_ok=True)
                return sz
        subprocess.run(
            ["/opt/homebrew/bin/cwebp", "-quiet", "-size", str(target_bytes), "-pass", "6", "-m", "4", str(tmp_png), "-o", str(dest_path)],
            check=True,
        )
        sz = dest_path.stat().st_size
        if sz <= max_bytes:
            tmp_png.unlink(missing_ok=True)
            return sz
        for q in (40, 30, 22):
            subprocess.run(
                ["/opt/homebrew/bin/cwebp", "-quiet", "-q", str(q), "-m", "4", str(tmp_png), "-o", str(dest_path)],
                check=True,
            )
            sz = dest_path.stat().st_size
            if sz <= max_bytes:
                tmp_png.unlink(missing_ok=True)
                return sz
    tmp_png.unlink(missing_ok=True)
    return dest_path.stat().st_size


def load_font(size: int):
    for fp in ["/System/Library/Fonts/Helvetica.ttc", "/System/Library/Fonts/Supplemental/Arial.ttf"]:
        if Path(fp).exists():
            try:
                return ImageFont.truetype(fp, size)
            except Exception:
                pass
    return ImageFont.load_default()


def make_contact_sheets(items: List[Tuple[str, str, str, Path]]) -> None:
    if not items:
        return
    cols, rows = 4, 4
    tw, th = 360, 270
    per_sheet = cols * rows
    font = load_font(12)
    for old in OUT_ROOT.glob("photo_contact_sheet*.png"):
        old.unlink()
    for start in range(0, len(items), per_sheet):
        chunk = items[start : start + per_sheet]
        sheet = Image.new("RGB", (cols * tw, rows * th), (252, 250, 247))
        draw = ImageDraw.Draw(sheet)
        for i, (key, route_name, lic, p) in enumerate(chunk):
            r, c = i // cols, i % cols
            x0, y0 = c * tw, r * th
            try:
                im = Image.open(p).convert("RGB")
                im.thumbnail((tw - 12, th - 42), Image.Resampling.LANCZOS)
                sheet.paste(im, (x0 + 6 + (tw - 12 - im.width) // 2, y0 + 6))
            except Exception:
                pass
            draw.text((x0 + 8, y0 + th - 32), f"{key} ({lic})", fill=(20, 19, 17), font=font)
            draw.text((x0 + 8, y0 + th - 16), route_name[:40], fill=(87, 83, 78), font=font)
        idx = start // per_sheet + 1
        out_p = OUT_ROOT / f"photo_contact_sheet_{idx}.png"
        sheet.save(out_p, optimize=True)
        print(f"SAVED {out_p}")


def main() -> int:
    RAW_CACHE.mkdir(parents=True, exist_ok=True)
    ASSETS_DIR.mkdir(parents=True, exist_ok=True)
    routes = json.loads(ROUTES_JSON.read_text(encoding="utf-8"))
    specs_by_id = {s["id"]: s for s in json.loads(SPECS_JSON.read_text(encoding="utf-8"))}

    # Clean stale photos
    for old in ASSETS_DIR.glob("*.webp"):
        old.unlink()

    used_pageids = set()
    category_cache: Dict[str, List[dict]] = {}
    ts_entries: List[str] = []
    sheet_items: List[Tuple[str, str, str, Path]] = []
    total_bytes = 0

    for route in routes:
        rid = route["id"]
        spec = specs_by_id.get(rid, {})
        explicit_files = spec.get("commonsFiles", [])
        exclude_patterns = [p.lower() for p in spec.get("excludePhotoTitles", [])]
        cats = spec.get("commonsCategories", [])
        print(f"Fetching photos for {rid} (files={len(explicit_files)}, cats={cats}) ...")
        candidates: List[dict] = []
        if explicit_files:
            candidates.extend(fetch_explicit_files(explicit_files))
            time.sleep(0.25)
        for cat in cats:
            if cat not in category_cache:
                category_cache[cat] = fetch_category_candidates(cat)
                time.sleep(0.35)
            candidates.extend(category_cache[cat])

        # Deduplicate, honour reproducible exclusions & prefer unused images
        unique: List[dict] = []
        seen_local = set()
        for c in candidates:
            pid = c["pageid"]
            if pid in seen_local or pid in used_pageids:
                continue
            title_low = c["title"].replace("_", " ").lower()
            if any(pat.replace("_", " ") in title_low for pat in exclude_patterns):
                continue
            seen_local.add(pid)
            unique.append(c)

        max_photos = int(spec.get("maxPhotos", 2 if total_bytes < MAX_TOTAL_BYTES - 350_000 else 1))
        photos_meta = []
        for c in unique:
            if len(photos_meta) >= max_photos:
                break
            raw_path = RAW_CACHE / f"wc_{c['pageid']}.img"
            try:
                if not raw_path.exists() or raw_path.stat().st_size < 1000:
                    r = requests.get(c["dl_url"], headers=HEADERS, timeout=25)
                    r.raise_for_status()
                    raw_path.write_bytes(r.content)
                    time.sleep(0.25)
                im = Image.open(BytesIO(raw_path.read_bytes()))
            except Exception as exc:
                print(f"    skip {c['title']}: {exc}")
                continue

            num = len(photos_meta) + 1
            asset_key = f"{rid}-{num}"
            dest = ASSETS_DIR / f"{asset_key}.webp"
            sz = encode_webp_under_limit(im, dest)
            if sz > MAX_WEBP_BYTES or total_bytes + sz > MAX_TOTAL_BYTES:
                print(f"    skip oversized {c['title']} ({sz / 1024:.1f} KB)")
                dest.unlink(missing_ok=True)
                continue
            total_bytes += sz
            used_pageids.add(c["pageid"])

            caption = route["name"]
            photos_meta.append({
                "id": asset_key,
                "assetKey": asset_key,
                "caption": caption,
                "author": c["author"],
                "licence": c["licence"],
                "licenceUrl": c["licence_url"],
                "sourceUrl": c["src_url"],
            })
            ts_entries.append(f"  '{asset_key}': require('../../../../assets/routes/{asset_key}.webp'),")
            sheet_items.append((asset_key, route["name"], c["licence"], dest))
            print(f"    OK {asset_key}.webp ({sz / 1024:.1f} KB) · {c['licence']} · {c['author']} · {c['title'][:50]}")

        route["photos"] = photos_meta
        if not photos_meta:
            print(f"    NOTE: 0 photos for {rid}")

    ROUTES_JSON.write_text(json.dumps(routes, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")

    ts_code = "\n".join([
        "// Auto-generated by scripts/routes/04_fetch_photos.py — do not edit manually.",
        "import type { ImageSourcePropType } from 'react-native';",
        "",
        "export const ROUTE_PHOTOS: Record<string, ImageSourcePropType> = {",
        *ts_entries,
        "};",
        "",
    ])
    PHOTOS_TS.write_text(ts_code, encoding="utf-8")

    make_contact_sheets(sheet_items)
    print(f"\nDONE: {len(ts_entries)} photos, total {total_bytes / 1_048_576:.2f} MB")
    return 0


if __name__ == "__main__":
    sys.exit(main())

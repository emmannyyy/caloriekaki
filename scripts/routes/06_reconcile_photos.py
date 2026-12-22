#!/usr/bin/env python3
"""Reconcile existing verified local route WebP photos without slow network fetches.

Reads Wikimedia author/licence/source metadata from NOTICE.md and routes.generated.json,
re-attaches renamed good photos to their new route IDs, drops explicitly rejected photos,
deletes every unused .webp file, updates routes.generated.json & routePhotos.generated.ts,
and cleanly rewrites section 4 of NOTICE.md (1-to-1 match with assets/routes/*.webp).
"""

from __future__ import annotations

import json
import re
import shutil
import sys
from pathlib import Path
from typing import Dict, List

REPO_ROOT = Path(__file__).resolve().parents[2]
ROUTES_JSON = REPO_ROOT / "src/features/running/data/routes.generated.json"
PHOTOS_TS = REPO_ROOT / "src/features/running/data/routePhotos.generated.ts"
ASSETS_DIR = REPO_ROOT / "assets/routes"
NOTICE_MD = REPO_ROOT / "NOTICE.md"

# Exact verified mapping: new_route_id -> list of OLD asset keys (without .webp)
PHOTO_PLAN: Dict[str, List[str]] = {
    "marina-bay-loop": ["marina-bay-loop-1", "marina-bay-loop-2"],
    "bay-east-marina-barrage": ["marina-bay-gardens-east-1", "marina-bay-gardens-east-2"],
    "kallang-basin-loop": ["kallang-basin-loop-1"],
    "singapore-river-quays": ["singapore-river-quays-1", "singapore-river-quays-2"],
    "botanic-gardens-loop": ["botanic-gardens-loop-1", "botanic-gardens-loop-2"],
    "macritchie-boardwalk-5k": ["macritchie-boardwalk-5k-1", "macritchie-boardwalk-5k-2"],
    "macritchie-perimeter-loop": ["macritchie-perimeter-loop-1", "macritchie-perimeter-loop-2"],
    "bishan-amk-park-loop": ["bishan-amk-park-loop-1", "bishan-amk-park-loop-2"],
    # kallang-practice-track-1 removed (bridge)
    "kallang-practice-track": [],
    "southern-ridges": ["southern-ridges-10k-1", "southern-ridges-10k-2"],
    # labrador-keppel-waterfront-2 removed (wall)
    "labrador-keppel-waterfront": ["labrador-keppel-waterfront-1"],
    "sentosa-beach-promenade": ["sentosa-beach-promenade-1", "sentosa-beach-promenade-2"],
    "alexandra-canal-pcn": [],
    "bedok-reservoir-loop": ["bedok-reservoir-loop-1", "bedok-reservoir-loop-2"],
    "east-coast-park-5k": ["east-coast-park-5k-1", "east-coast-park-5k-2"],
    "east-coast-park-10k": ["east-coast-park-10k-1", "east-coast-park-10k-2"],
    "east-coast-marina-half": ["east-coast-marina-half-1"],
    "pasir-ris-park-coastal": ["pasir-ris-park-loop-1", "pasir-ris-park-loop-2"],
    "changi-beach-boardwalk": ["changi-beach-boardwalk-1", "changi-beach-boardwalk-2"],
    "serangoon-stadium-track": ["serangoon-stadium-track-1"],
    "punggol-waterway-promenade": ["punggol-waterway-loop-1", "punggol-waterway-loop-2"],
    "coney-island-run": ["coney-island-punggol-loop-1", "coney-island-punggol-loop-2"],
    # lower-seletar-yishun-dam-1 removed (MRT window + rail track)
    "rowers-bay-yishun-dam": ["lower-seletar-yishun-dam-2"],
    "woodlands-waterfront-admiralty": [
        "woodlands-waterfront-admiralty-1",
        "woodlands-waterfront-admiralty-2",
    ],
    "hougang-stadium-track": [],
    "rail-corridor-central": ["rail-corridor-central-1", "rail-corridor-central-2"],
    # rail-corridor-south-1 & -2 removed (former Tanjong Pagar station, not on route)
    "rail-corridor-south": [],
    # jurong-lake-gardens-loop-2 removed (Chinese Gardens; route is Lakeside Garden only)
    "jurong-lake-gardens": ["jurong-lake-gardens-loop-1"],
    "west-coast-park-coastal": ["west-coast-park-loop-1"],
    "clementi-stadium-track": ["clementi-stadium-track-1"],
    "jurong-west-stadium-track": ["jurong-west-stadium-track-1"],
}

AUTHOR_CLEANUPS = {
    "No machine-readable author provided. Calvin Teo assumed (bas": "Calvin Teo",
    "This Photo was taken by Timothy A. Gonsalves . Feel free to": "Timothy A. Gonsalves",
    "Photograph by Mike Peel ( www.mikepeel.net ).": "Mike Peel",
    "Adhirk at English Wikipedia (Adhir Kirtikar).": "Adhir Kirtikar",
    "Russianroulette2004 at English Wikipedia .": "Russianroulette2004",
    "Balaji Dutt M V from Singapore.": "Balaji Dutt M V",
    "Anandajoti Bhikkhu from Sadao, Thailand": "Anandajoti Bhikkhu",
}


def parse_notice_metadata(notice_text: str) -> Dict[str, dict]:
    meta: Dict[str, dict] = {}
    row_re = re.compile(
        r"^\|\s*`assets/routes/([^`]+)\.webp`\s*\|\s*([^|]+?)\s*\|\s*([^|]+?)\s*\|\s*"
        r"\[([^\]]+)\]\((https?://[^ ]+)\)\s*\|\s*\[[^\]]+\]\((https?://[^ ]+)\)\s*\|$"
    )
    for line in notice_text.splitlines():
        m = row_re.match(line.strip())
        if not m:
            continue
        key, _route_name, author, licence, lic_url, src_url = m.groups()
        author = AUTHOR_CLEANUPS.get(author.strip(), author.strip())
        meta[key.strip()] = {
            "author": author,
            "licence": licence.strip(),
            "licenceUrl": lic_url.strip(),
            "sourceUrl": src_url.strip(),
        }
    return meta


def main() -> int:
    notice_text = NOTICE_MD.read_text(encoding="utf-8")
    sec4_marker = "## 4. Running routes, maps, weather & photos"
    if sec4_marker not in notice_text:
        raise RuntimeError(f"Could not find '{sec4_marker}' in NOTICE.md")
    meta_by_old_key = parse_notice_metadata(notice_text)

    routes = json.loads(ROUTES_JSON.read_text(encoding="utf-8"))
    for r in routes:
        for ph in r.get("photos", []):
            k = ph.get("assetKey")
            if k and k not in meta_by_old_key:
                meta_by_old_key[k] = {
                    "author": AUTHOR_CLEANUPS.get(ph["author"], ph["author"]),
                    "licence": ph["licence"],
                    "licenceUrl": ph["licenceUrl"],
                    "sourceUrl": ph["sourceUrl"],
                }

    # Copy kept images into a staging folder first so renames cannot clobber anything
    staging = ASSETS_DIR.parent / "_routes_staging_tmp"
    if staging.exists():
        shutil.rmtree(staging)
    staging.mkdir(parents=True, exist_ok=True)

    ts_entries: List[str] = []
    notice_rows: List[str] = []

    for route in routes:
        rid = route["id"]
        old_keys = PHOTO_PLAN.get(rid, [])
        photos_meta = []
        for idx, old_key in enumerate(old_keys, 1):
            src = ASSETS_DIR / f"{old_key}.webp"
            if not src.exists():
                raise FileNotFoundError(f"Expected source photo missing: {src}")
            if old_key not in meta_by_old_key:
                raise KeyError(f"Missing Wikimedia metadata for {old_key}")
            m = meta_by_old_key[old_key]
            new_key = f"{rid}-{idx}"
            shutil.copy2(src, staging / f"{new_key}.webp")
            photos_meta.append({
                "id": new_key,
                "assetKey": new_key,
                "caption": route["name"],
                "author": m["author"],
                "licence": m["licence"],
                "licenceUrl": m["licenceUrl"],
                "sourceUrl": m["sourceUrl"],
            })
            ts_entries.append(f"  '{new_key}': require('../../../../assets/routes/{new_key}.webp'),")
            notice_rows.append(
                f"| `assets/routes/{new_key}.webp` | {route['name']} | {m['author']} | "
                f"[{m['licence']}]({m['licenceUrl']}) | [Wikimedia Commons]({m['sourceUrl']}) |"
            )
        route["photos"] = photos_meta

    # Replace assets/routes/*.webp cleanly with staging contents
    for old_webp in ASSETS_DIR.glob("*.webp"):
        old_webp.unlink()
    for new_webp in sorted(staging.glob("*.webp")):
        shutil.move(str(new_webp), str(ASSETS_DIR / new_webp.name))
    shutil.rmtree(staging)

    ROUTES_JSON.write_text(json.dumps(routes, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")

    ts_code = "\n".join([
        "// Auto-generated by scripts/routes/06_reconcile_photos.py — do not edit manually.",
        "import type { ImageSourcePropType } from 'react-native';",
        "",
        "export const ROUTE_PHOTOS: Record<string, ImageSourcePropType> = {",
        *ts_entries,
        "};",
        "",
    ])
    PHOTOS_TS.write_text(ts_code, encoding="utf-8")

    # Rewrite section 4 of NOTICE.md cleanly
    prefix = notice_text.split(sec4_marker)[0].rstrip()
    sec4 = "\n".join([
        sec4_marker,
        "",
        "The Singapore running route library (`src/features/running/data/routes.generated.json`), elevation profiles and bundled route photos (`assets/routes/`) are built by `scripts/routes/` from the open datasets below.",
        "",
        "- **OpenStreetMap contributors** — Singapore extract via BBBike (`https://download.bbbike.org/osm/bbbike/Singapore/Singapore.osm.gz`). Made available under the **Open Database Licence (ODbL) 1.0**: https://opendatacommons.org/licenses/odbl/1-0/",
        "- **Copernicus DEM GLO-30** (`N01E103`) — European Space Agency / Copernicus WorldDEM-30 (`https://copernicus-dem-30m.s3.amazonaws.com/`). Produced using Copernicus WorldDEM-30 © DLR e.V. 2010–2014 and © Airbus Defence and Space GmbH 2014–2018 provided under COPERNICUS by the European Union and ESA; all rights reserved. Free and open access licence for commercial and non-commercial use with attribution.",
        "- **data.gov.sg / NEA Real-Time Weather APIs** — 2-hour weather forecast, rainfall, WBGT, air temperature, relative humidity, PSI haze and UV index (`https://api-open.data.gov.sg`). Contains information accessed under the **Singapore Open Data Licence v1.0**: https://data.gov.sg/open-data-licence",
        "- **NParks & ActiveSG published route references** — used only to cross-check computed distances and confirm public access on MacRitchie Nature Trail (`https://www.nparks.gov.sg/visit/parks/park-detail/macritchie-reservoir-park`). Public facility and open data terms: https://data.gov.sg/open-data-licence",
        "- **OneMap (Singapore Land Authority)** — `Grey` map tiles used strictly at build time to render static verification previews in `docs/screenshots/running/`. Contains information accessed under the **Singapore Open Data Licence v1.0**: https://data.gov.sg/open-data-licence. The runtime iOS app uses Apple Maps natively.",
        "",
        "### Route photographs (Wikimedia Commons)",
        "",
        "Every photo below is resized locally to 1000 px wide WebP under 90 KB and is used under its original open licence:",
        "",
        "| File | Route | Author | Licence | Source |",
        "|---|---|---|---|---|",
        *notice_rows,
        "",
    ])
    NOTICE_MD.write_text(prefix + "\n\n" + sec4, encoding="utf-8")

    total_bytes = sum(p.stat().st_size for p in ASSETS_DIR.glob("*.webp"))
    print(f"DONE reconciling {len(ts_entries)} photos across {len(routes)} routes ({total_bytes / 1_048_576:.2f} MB)")
    return 0


if __name__ == "__main__":
    sys.exit(main())

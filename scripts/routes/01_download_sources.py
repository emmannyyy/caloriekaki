#!/usr/bin/env python3
"""Download open source data for Singapore running routes into the external cache."""

from __future__ import annotations

import os
import sys
from pathlib import Path
import requests

CACHE_DIR = Path(os.environ.get("ROUTE_CACHE_DIR", "/Volumes/Regular Files/Repos/caloriekaki-routes/cache"))
HEADERS = {"User-Agent": "SG-Route-Library-Builder/1.0 (https://www.openstreetmap.org; open-data)"}

SOURCES = [
    (
        "Singapore.osm.gz",
        "https://download.bbbike.org/osm/bbbike/Singapore/Singapore.osm.gz",
        10_000_000,
    ),
    (
        "N01E103_DEM.tif",
        "https://copernicus-dem-30m.s3.amazonaws.com/Copernicus_DSM_COG_10_N01_00_E103_00_DEM/Copernicus_DSM_COG_10_N01_00_E103_00_DEM.tif",
        5_000_000,
    ),
]


def download_file(filename: str, url: str, min_bytes: int) -> Path:
    dest = CACHE_DIR / filename
    if dest.exists() and dest.stat().st_size >= min_bytes:
        print(f"CACHED {dest.name} ({dest.stat().st_size / 1_048_576:.1f} MB)")
        return dest

    tmp = dest.with_suffix(dest.suffix + ".part")
    print(f"DOWNLOADING {filename} from {url} ...")
    with requests.get(url, headers=HEADERS, stream=True, timeout=180) as resp:
        resp.raise_for_status()
        total = 0
        with open(tmp, "wb") as f:
            for chunk in resp.iter_content(chunk_size=1024 * 256):
                if chunk:
                    f.write(chunk)
                    total += len(chunk)
    if total < min_bytes:
        tmp.unlink(missing_ok=True)
        raise RuntimeError(f"Downloaded {filename} too small ({total} bytes)")
    tmp.replace(dest)
    print(f"SAVED {dest.name} ({total / 1_048_576:.1f} MB)")
    return dest


def main() -> int:
    CACHE_DIR.mkdir(parents=True, exist_ok=True)
    for name, url, min_bytes in SOURCES:
        download_file(name, url, min_bytes)
    return 0


if __name__ == "__main__":
    sys.exit(main())

#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/../.."
python3 scripts/routes/01_download_sources.py
python3 scripts/routes/02_build_osm_index.py
python3 scripts/routes/03_build_routes.py
python3 scripts/routes/04_fetch_photos.py
python3 scripts/routes/05_render_previews.py

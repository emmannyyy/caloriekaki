# Running feature research

This note summarises what Strava offers runners, which open data and libraries we can legally use in Singapore, and what we chose to build for Otterly Fit.

## 1. What Strava offers runners

| Feature | Free or paid | Worth having in Otterly Fit? |
|---|---|---|
| GPS run recording (distance, time, pace, splits, elevation) | Free | Yes. Core need when running with a phone. |
| Post-run map and activity log | Free | Yes. Ties straight into existing progress charts and Apple Health saving. |
| Auto-pause and pause/resume | Free | Yes. Essential at Singapore traffic lights and crossings. |
| Route library and discovery | Paid | Yes. Curated local Singapore routes with honest facts, photos and maps. |
| Route builder (draw custom courses) | Paid | No for v1. Curated, path-checked routes matter more than drawing tools. |
| Matched runs (compare past efforts on the same course) | Paid | Yes. Simple on-device comparison across earlier runs on the same route. |
| Global and personal heatmaps | Paid | No. Requires server-side GPS upload and aggregation. |
| Segments and leaderboards | Paid (full leaderboards) | No. Encourages sprinting across busy crossings and requires uploading tracks. |
| Live Beacon safety sharing | Free (mobile) | No. Requires continuous server location sharing. |
| Clubs, feed, kudos, challenges | Free | No. Otterly Fit is a private, personal log rather than a social network. |
| Fitness and relative effort analytics | Paid | No. Existing weekly volume, pace trend and Apple Health metrics cover this simply. |

We take product ideas only — never Strava's data, heatmaps, segments, names, screenshots, logos or API output. The same rule applies to AllTrails, Komoot and Google Maps.

## 2. Open data and open-source building blocks

| Source | What it gives us | Licence | Verified URL |
|---|---|---|---|
| **OpenStreetMap** (via BBBike Singapore extract) | Real footpath, park connector, trail, boardwalk and athletics track geometry; road crossings; `surface`, `lit`, `access` tags; public toilets, drinking water fountains and MRT stations; restricted military/airfield polygons for exclusion checks. | **ODbL 1.0** — attribution required. | https://download.bbbike.org/osm/bbbike/Singapore/Singapore.osm.gz (`https://opendatacommons.org/licenses/odbl/1-0/`) |
| **Copernicus DEM GLO-30** (`N01E103`) | 30 m global elevation raster (Cloud-Optimised GeoTIFF) used offline at build time to derive elevation gain, loss and route profiles without hitting a rate-limited or non-commercial API. | **Copernicus Sentinel/DEM Free and Open Data Licence** — free commercial use with attribution. | https://copernicus-dem-30m.s3.amazonaws.com/Copernicus_DSM_COG_10_N01_00_E103_00_DEM/Copernicus_DSM_COG_10_N01_00_E103_00_DEM.tif |
| **data.gov.sg / NEA Real-Time APIs** | No-key JSON endpoints for 2-hour weather forecast, 5-minute rainfall, wet-bulb globe temperature (WBGT), air temperature, relative humidity, 24-hour PSI haze and hourly UV index. Payloads are island-wide, so user coordinates never leave the phone. | **Singapore Open Data Licence v1.0** — attribution required. | https://api-open.data.gov.sg/v2/real-time/api/two-hr-forecast (`https://data.gov.sg/open-data-licence`) |
| **NParks / ActiveSG published lengths** | Reference lengths used to cross-check computed route distances (e.g. MacRitchie 11 km, Bedok Reservoir 4.3 km, Punggol Waterway 8.4 km, Southern Ridges 10 km, 400 m public tracks). | **Singapore Open Data Licence v1.0** / public facility information. | https://www.nparks.gov.sg/ and https://www.activesgcircle.gov.sg/ |
| **OneMap Singapore tiles** (`Grey`) | Used **only at build time** to render static verification previews and contact sheets of every route. The iOS app itself uses Apple Maps natively. | **Singapore Open Data Licence v1.0** — attribution required. | https://www.onemap.gov.sg/maps/tiles/ |
| **Wikimedia Commons** | Place photographs filtered strictly to `CC0`, `CC BY`, `CC BY-SA` or `Public domain` licences with verified author and source URLs. Resized locally to 1000 px WebP under 90 KB each. | Per-file open licence (**CC0 / CC BY / CC BY-SA / Public Domain**). | https://commons.wikimedia.org/ |
| **Expo SDK 58 native packages** (`expo-maps@58.0.11`, `expo-location@58.0.24`, `expo-task-manager@58.0.15`) | Native Apple Maps (`MapKit`) on iOS with standard, satellite and hybrid views and no API key; while-in-use location with background indicator while the screen is locked. | **MIT Licence**. | https://docs.expo.dev/versions/v58.0.0/sdk/maps/ |

Why we avoided two alternatives:
- **Open-Meteo public elevation API** was skipped because its free hosted tier restricts commercial use. Bundling elevation derived from Copernicus DEM GLO-30 removes runtime calls and licensing risk.
- **Google Maps SDK on iOS** was skipped because it needs an API key and adds SDK bloat. Native Apple Maps via `expo-maps` needs zero key and matches iOS system styling.

## 3. What we will build, and what we left out

### Building now
- **Route library:** 30+ verified Singapore routes across central, east, west, north and south Singapore, spanning 2.4 km (6 × 400 m public athletics tracks) to 21.1 km (East Coast Park to Marina Barrage half-marathon out-and-back). Every route is computed from OSM paths via reproducible Python scripts in `scripts/routes/`, checked against restricted areas and banned roads, and compared against published lengths.
- **Honest suitability facts:** car-free share, road crossings, surface mix, night lighting, shade, likely crowds, public toilets and water points. Every row is marked as either **Map data** or **Estimate** so the app never invents a safety claim.
- **Live conditions:** fetches island-wide data.gov.sg feeds locally on the phone (rounded/no coordinates sent) and gives a plain-English verdict such as "Good to go" or "Too hot (WBGT 33.4°C) — wait until 6 pm".
- **Find a route:** list and map views, optional distance sorting when location is allowed, and filters for distance, area, surface, mostly car-free and lit at night. Works fully without location.
- **Route page:** photos with credits, interactive Apple Maps view (standard, satellite, hybrid) with start/finish, km markers, toilets and water, elevation chart, suitability breakdown, live conditions, directions in Apple Maps and Start run.
- **Live run recorder:** GPS distance, moving time, current and average pace, km splits, live path overlaid on the chosen route, off-route notice, pause and auto-pause, strict standing-still drift filtering, locked-screen tracking using while-in-use permission only, and crash recovery draft. Saves a normal `WorkoutSession` (`category: 'running'`) plus on-device path/splits so existing progress charts and Apple Health keep working.
- **After a run:** recorded path map, splits chart and comparison against earlier runs on the same route.

### Left out (and why)
- **Social feed, clubs, kudos, challenges:** Otterly Fit stays private and personal.
- **Segments and leaderboards:** Uploading GPS tracks conflicts with the local-only rule, and competitive segments encourage unsafe sprints across crossings.
- **Heatmaps and live Beacon:** Both require sending continuous location histories to a server.
- **In-app route drawing and turn-by-turn voice navigation:** Out of scope for v1; handoff to Apple Maps gets runners to the start, and the live line plus off-route notice guide them on the course.
- **Uploading run paths to Coach or Convex:** Excluded explicitly for privacy. Only normal run summary fields (`WorkoutSession.runMetrics`) stay in the existing local workout store.

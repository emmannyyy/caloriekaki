# NOTICE & ATTRIBUTIONS — Otterly Fit

Otterly Fit bundles a local Singapore food nutrition index (`src/data/sgFoodIndex.json`)
built from the open datasets and published nutrition panels listed below.

## 1. HPB Singapore FoodID (SG FoodID)

The HPB SG FoodID items in `src/data/sgFoodIndex.json` are derived from the
**Singapore Food Insights Database (SG FoodID)** published by the
**Health Promotion Board (HPB), Singapore**, and accessed via the MIT-licensed
`theepicflyer/bao` reference mirror:

- Dataset file: `data/reference/sgfoodid.jsonl.gz`
  - https://raw.githubusercontent.com/theepicflyer/bao/main/data/reference/sgfoodid.jsonl.gz
- Alias file: `data/reference/aliases.json`
  - https://raw.githubusercontent.com/theepicflyer/bao/main/data/reference/aliases.json

Required HPB / SG FoodID attribution:

> Contains information from Singapore Food Insights Database (SG FoodID)
> accessed on 2026-10-21 from Health Promotion Board which is made available
> under the terms found at https://pphtpc.hpb.gov.sg/web/sgfoodid.
> The information contained within this dataset is provided on an "as-is"
> basis. The data, including but not limited to nutritional information, is
> subject to inherent limitations. No warranty or representation is made as to
> the accuracy or completeness of the data contained herein.

Nutrition values from SG FoodID are published per 100 g / 100 ml in the source
dataset and are scaled in our build script to the dataset's default serving
size. Do not treat these values as medical advice.

### `theepicflyer/bao` MIT License (data mirror / tooling)

The SG FoodID mirror and alias mapping are made available under the MIT License:

```
MIT License

Copyright (c) 2026 theepicflyer

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
```

The raw `sgfoodid.jsonl.gz` and `aliases.json` files are fetched at build time
by `scripts/build_sg_food_db.mjs`; they are not committed to this repository.

## 2. Singapore Chain & Kopitiam Nutrition (`source: 'sg_chain'`)

Items in `src/data/sgChains.ts` (and their generated entries in
`src/data/sgFoodIndex.json`) are based on nutrition information published by or
for the respective brands/outlets in Singapore. Brand names, product names and
trademarks remain the property of their respective owners; Otterly Fit is not
affiliated with or endorsed by these brands.

Primary published references include:

- **McDonald's Singapore** — official nutrition pages:
  https://www.mcdonalds.com.sg/food-menu (e.g. McSpicy, Big Mac, Filet-O-Fish,
  McChicken, McWings, French Fries, Hash Brown, Iced Milo, Sausage McMuffin with Egg)
- **KFC Singapore** — Nutrition & Allergen information:
  https://www.kfc.com.sg/nutritionandallergen (Original Recipe and Hot & Crispy
  chicken pieces) and published Singapore side listings for Zinger, Whipped Potato
  and Coleslaw.
- **Subway Singapore** — Singapore Nutrition Information guides:
  https://subwayisfresh.com.sg/ (Roasted Chicken Breast, Turkey Breast, Tuna Mayo,
  Steak & Cheese, Italian B.M.T., Chicken Teriyaki, Subway Club).
- **Ya Kun Kaya Toast** — Nutritional Information Panels (drinks per 100 ml,
  scaled to standard cup sizes) and published food values:
  https://app.yakun.com/nutritional-information
- **Toast Box** — published Singapore nutrition information:
  https://toastbox.sg/
- **Stuff'd** — official nutrition intake calculator / published Singapore values:
  https://www.stuffd.com/sg/nutrition/
- **LiHO** — published Singapore menu nutrition data:
  https://bbtea.sg/menus/liho-tea/
- **Gong Cha** — published Singapore milk tea calorie references:
  https://www.gong-cha.com/our-products and Singapore bubble-tea nutrition reports.
- **Starbucks Singapore** — official beverage nutrition per 100 ml:
  https://www.starbucks.com.sg/oatmilk-latte (Oatmilk Latte) and Singapore menu
  nutrition listings for Americano.
- **Hawker / Kopitiam common drinks** — values aligned with HPB SG FoodID
  standard-cup servings for kopi/teh modifiers, Milo dinosaur, barley, bandung and
  fresh sugarcane juice.

Chain nutrition values are per stated serving and are subject to recipe,
portion and seasonal variation. Values marked as estimates or derived from
published component panels should be treated as guidance, not lab-measured facts.

### Packaged drinks

Bottled, canned and packet drinks in `src/data/sgDrinks.ts` are nutrition facts copied from Singapore labels, as
published by the brand (coca-cola.com/sg, 100plus.com.sg, redbull.com/sg-en) or by FairPrice
(https://www.fairprice.com.sg), read on 24 December 2026. Each entry carries its own source link. Recipes change, so
the label on the pack is always the better source. Otterly Fit is not affiliated with or endorsed by these brands or
FairPrice.

## 3. Open Food Facts (barcode lookups)

`src/services/barcode.ts` queries the Open Food Facts API at runtime for
packaged-food barcode lookups:
https://world.openfoodfacts.org/api/v2/product/{barcode}.json

Open Food Facts database contents are made available under the
**Open Database License (ODbL)** — https://opendatacommons.org/licenses/odbl/1-0/ —
with individual images/content under CC-BY-SA. Open Food Facts does not
guarantee accuracy or completeness of product data.

## Regional dish estimates

`src/data/regionalDishes.json` is calculated by `scripts/build_regional_dishes.mjs` from typical ingredient
weights written for Otterly Fit. Nutrition per 100 g of each ingredient comes from:

- **USDA FoodData Central, FNDDS (survey foods), October 2024.** U.S. Department of Agriculture, Agricultural
  Research Service. Public domain. https://fdc.nal.usda.gov
- **HPB SG FoodID**, under the terms and attribution above.

These are estimates, shown as such in the app. On dishes that HPB also publishes, the method was about 20% off on
average (`scripts/food-data/method-check.txt`).

## 4. Running routes, maps, weather & photos

The Singapore running route library (`src/features/running/data/routes.generated.json`), elevation profiles and bundled route photos (`assets/routes/`) are built by `scripts/routes/` from the open datasets below.

- **OpenStreetMap contributors** — Singapore extract via BBBike (`https://download.bbbike.org/osm/bbbike/Singapore/Singapore.osm.gz`). Made available under the **Open Database Licence (ODbL) 1.0**: https://opendatacommons.org/licenses/odbl/1-0/
- **Copernicus DEM GLO-30** (`N01E103`) — European Space Agency / Copernicus WorldDEM-30 (`https://copernicus-dem-30m.s3.amazonaws.com/`). Produced using Copernicus WorldDEM-30 © DLR e.V. 2010–2014 and © Airbus Defence and Space GmbH 2014–2018 provided under COPERNICUS by the European Union and ESA; all rights reserved. Free and open access licence for commercial and non-commercial use with attribution.
- **data.gov.sg / NEA Real-Time Weather APIs** — 2-hour weather forecast, rainfall, WBGT, air temperature, relative humidity, PSI haze and UV index (`https://api-open.data.gov.sg`). Contains information accessed under the **Singapore Open Data Licence v1.0**: https://data.gov.sg/open-data-licence
- **NParks & ActiveSG published route references** — used only to cross-check computed distances and confirm public access on MacRitchie Nature Trail (`https://www.nparks.gov.sg/visit/parks/park-detail/macritchie-reservoir-park`). Public facility and open data terms: https://data.gov.sg/open-data-licence
- **OneMap (Singapore Land Authority)** — `Grey` map tiles used strictly at build time to render static verification previews in `docs/screenshots/running/`. Contains information accessed under the **Singapore Open Data Licence v1.0**: https://data.gov.sg/open-data-licence. The runtime iOS app uses Apple Maps natively.

### Route photographs (Wikimedia Commons)

Every photo below is resized locally to 1000 px wide WebP under 90 KB and is used under its original open licence:

| File | Route | Author | Licence | Source |
|---|---|---|---|---|
| `assets/routes/marina-bay-loop-1.webp` | Marina Bay Loop | Richard Horvath | [CC BY-SA 3.0](https://creativecommons.org/licenses/by-sa/3.0) | [Wikimedia Commons](https://commons.wikimedia.org/wiki/File:Double_Helix_Footbridge,_Singapore_River_-_panoramio.jpg) |
| `assets/routes/marina-bay-loop-2.webp` | Marina Bay Loop | Balon Greyjoy | [CC0](http://creativecommons.org/publicdomain/zero/1.0/deed.en) | [Wikimedia Commons](https://commons.wikimedia.org/wiki/File:20190819_Marina_Bay_Grandstand-1.jpg) |
| `assets/routes/bay-east-marina-barrage-1.webp` | Bay East Garden & Marina Barrage | Anass Sedrati | [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0) | [Wikimedia Commons](https://commons.wikimedia.org/wiki/File:Gardens_by_the_Bay_East_-_Singapore_-_August_2023_-_1.jpg) |
| `assets/routes/bay-east-marina-barrage-2.webp` | Bay East Garden & Marina Barrage | Anass Sedrati | [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0) | [Wikimedia Commons](https://commons.wikimedia.org/wiki/File:Gardens_by_the_Bay_East_-_Singapore_-_August_2023_-_2.jpg) |
| `assets/routes/kallang-basin-loop-1.webp` | Kallang Basin Loop | William Cho | [CC BY-SA 2.0](https://creativecommons.org/licenses/by-sa/2.0) | [Wikimedia Commons](https://commons.wikimedia.org/wiki/File:Track_path_at_Tanjong_Rhu_across_the_Singapore_Indoor_Stadium.jpg) |
| `assets/routes/singapore-river-quays-1.webp` | Singapore River Quays Loop | LN9267 | [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0) | [Wikimedia Commons](https://commons.wikimedia.org/wiki/File:Anderson_Bridge,_Singapore_09-11-2023.jpg) |
| `assets/routes/singapore-river-quays-2.webp` | Singapore River Quays Loop | LN9267 | [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0) | [Wikimedia Commons](https://commons.wikimedia.org/wiki/File:Boat_Quay_and_Elgin_Bridge_09-11-2023.jpg) |
| `assets/routes/botanic-gardens-loop-1.webp` | Singapore Botanic Gardens | Balon Greyjoy | [CC0](http://creativecommons.org/publicdomain/zero/1.0/deed.en) | [Wikimedia Commons](https://commons.wikimedia.org/wiki/File:20190819_Singapore_Botanic_Gardens_walkway-1.jpg) |
| `assets/routes/botanic-gardens-loop-2.webp` | Singapore Botanic Gardens | Balon Greyjoy | [CC0](http://creativecommons.org/publicdomain/zero/1.0/deed.en) | [Wikimedia Commons](https://commons.wikimedia.org/wiki/File:20190819_Singapore_Botanic_Gardens_walkway-3.jpg) |
| `assets/routes/macritchie-boardwalk-5k-1.webp` | MacRitchie Boardwalk 5K | KimonBerlin | [CC BY-SA 2.0](https://creativecommons.org/licenses/by-sa/2.0) | [Wikimedia Commons](https://commons.wikimedia.org/wiki/File:MacRitchie_Reservoir_Park_(12422070585).jpg) |
| `assets/routes/macritchie-boardwalk-5k-2.webp` | MacRitchie Boardwalk 5K | Timothy A. Gonsalves | [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0) | [Wikimedia Commons](https://commons.wikimedia.org/wiki/File:Lornie_Trail_Marker_MacRitchie_Singapore_Feb23_D72_25349.jpg) |
| `assets/routes/macritchie-perimeter-loop-1.webp` | MacRitchie Nature Trail (11 km) | LN9267 | [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0) | [Wikimedia Commons](https://commons.wikimedia.org/wiki/File:MacRitchie_Reservoir_08-08-2025(1).jpg) |
| `assets/routes/macritchie-perimeter-loop-2.webp` | MacRitchie Nature Trail (11 km) | LN9267 | [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0) | [Wikimedia Commons](https://commons.wikimedia.org/wiki/File:MacRitchie_Reservoir_08-08-2025(10).jpg) |
| `assets/routes/southern-ridges-1.webp` | Southern Ridges | KimonBerlin | [CC BY-SA 2.0](https://creativecommons.org/licenses/by-sa/2.0) | [Wikimedia Commons](https://commons.wikimedia.org/wiki/File:Southern_Ridges_Walk_(12336260945).jpg) |
| `assets/routes/southern-ridges-2.webp` | Southern Ridges | KimonBerlin | [CC BY-SA 2.0](https://creativecommons.org/licenses/by-sa/2.0) | [Wikimedia Commons](https://commons.wikimedia.org/wiki/File:Southern_Ridges_Walk_(12336289125).jpg) |
| `assets/routes/labrador-keppel-waterfront-1.webp` | Labrador & Berlayer Creek | Mallesh1990 | [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0) | [Wikimedia Commons](https://commons.wikimedia.org/wiki/File:Beach_view_from_BUKIT_CHERMIN.jpg) |
| `assets/routes/sentosa-beach-promenade-1.webp` | Sentosa Beach Promenade | pcwiles | [CC BY 3.0](https://creativecommons.org/licenses/by/3.0) | [Wikimedia Commons](https://commons.wikimedia.org/wiki/File:Beach_bar_Sentosa_island_-_panoramio.jpg) |
| `assets/routes/sentosa-beach-promenade-2.webp` | Sentosa Beach Promenade | Calvin Teo | [CC BY-SA 2.5](https://creativecommons.org/licenses/by-sa/2.5) | [Wikimedia Commons](https://commons.wikimedia.org/wiki/File:Sentosa_siloso_beach.jpg) |
| `assets/routes/bedok-reservoir-loop-1.webp` | Bedok Reservoir Loop | Ajarina | [CC BY-SA 3.0](https://creativecommons.org/licenses/by-sa/3.0) | [Wikimedia Commons](https://commons.wikimedia.org/wiki/File:Singapore-Bedok-Reservoir.jpg) |
| `assets/routes/bedok-reservoir-loop-2.webp` | Bedok Reservoir Loop | Wzhkevin | [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0) | [Wikimedia Commons](https://commons.wikimedia.org/wiki/File:North-eastern_shore_of_Bedok_Reservoir.jpg) |
| `assets/routes/east-coast-park-5k-1.webp` | East Coast Park 5K | Mike Peel | [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0) | [Wikimedia Commons](https://commons.wikimedia.org/wiki/File:At_East_Coast_Park,_Singapore_2023_001.jpg) |
| `assets/routes/east-coast-park-5k-2.webp` | East Coast Park 5K | Mike Peel | [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0) | [Wikimedia Commons](https://commons.wikimedia.org/wiki/File:At_East_Coast_Park,_Singapore_2023_003.jpg) |
| `assets/routes/east-coast-park-10k-1.webp` | East Coast Park 10K | Adhir Kirtikar | [CC BY-SA 3.0](https://creativecommons.org/licenses/by-sa/3.0) | [Wikimedia Commons](https://commons.wikimedia.org/wiki/File:View_of_Bedok_Jetty_from_East_Coast_Park,_Singapore_-_20101120.jpg) |
| `assets/routes/east-coast-park-10k-2.webp` | East Coast Park 10K | Russianroulette2004 | [CC BY-SA 3.0](http://creativecommons.org/licenses/by-sa/3.0/) | [Wikimedia Commons](https://commons.wikimedia.org/wiki/File:Anglers_at_Bedok_Jetty,_Singapore_-_20070315.jpg) |
| `assets/routes/east-coast-marina-half-1.webp` | East Coast to Marina Barrage Half | LN9267 | [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0) | [Wikimedia Commons](https://commons.wikimedia.org/wiki/File:Gardens_by_the_Bay_Marina_Barrage_14-05-2024(1).jpg) |
| `assets/routes/pasir-ris-park-coastal-1.webp` | Pasir Ris Park Coastal Path | cattan2011 | [CC BY 2.0](https://creativecommons.org/licenses/by/2.0) | [Wikimedia Commons](https://commons.wikimedia.org/wiki/File:Pasir_Ris_Park,_Singapore_-_49503650121.jpg) |
| `assets/routes/pasir-ris-park-coastal-2.webp` | Pasir Ris Park Coastal Path | cattan2011 | [CC BY 2.0](https://creativecommons.org/licenses/by/2.0) | [Wikimedia Commons](https://commons.wikimedia.org/wiki/File:Pasir_Ris_Park_sunrise,_Singapore_-_49503245803.jpg) |
| `assets/routes/changi-beach-boardwalk-1.webp` | Changi Point & Beach Park | LN9267 | [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0) | [Wikimedia Commons](https://commons.wikimedia.org/wiki/File:Changi_Beach_10-08-2025(1).jpg) |
| `assets/routes/changi-beach-boardwalk-2.webp` | Changi Point & Beach Park | LN9267 | [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0) | [Wikimedia Commons](https://commons.wikimedia.org/wiki/File:Changi_Beach_10-08-2025(10).jpg) |
| `assets/routes/serangoon-stadium-track-1.webp` | Serangoon Stadium Track | ProjectManhattan | [CC BY-SA 3.0](https://creativecommons.org/licenses/by-sa/3.0) | [Wikimedia Commons](https://commons.wikimedia.org/wiki/File:Serangoon_stadium_on_a_Sunday_morning.jpg) |
| `assets/routes/punggol-waterway-promenade-1.webp` | Punggol Waterway Promenade | Erwin Soo | [CC BY 2.0](https://creativecommons.org/licenses/by/2.0) | [Wikimedia Commons](https://commons.wikimedia.org/wiki/File:Punggol_Waterway_in_2013.jpg) |
| `assets/routes/punggol-waterway-promenade-2.webp` | Punggol Waterway Promenade | Lee Jee Tshoon Lee | [CC BY-SA 3.0](https://creativecommons.org/licenses/by-sa/3.0) | [Wikimedia Commons](https://commons.wikimedia.org/wiki/File:Punggol_Waterway_-_panoramio_(3).jpg) |
| `assets/routes/coney-island-run-1.webp` | Coney Island Trail | LN9267 | [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0) | [Wikimedia Commons](https://commons.wikimedia.org/wiki/File:Coney_Island_07-08-2025(10).jpg) |
| `assets/routes/coney-island-run-2.webp` | Coney Island Trail | LN9267 | [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0) | [Wikimedia Commons](https://commons.wikimedia.org/wiki/File:Coney_Island_07-08-2025(12).jpg) |
| `assets/routes/rowers-bay-yishun-dam-1.webp` | Rower's Bay & Yishun Dam | Balaji Dutt M V | [CC BY 2.0](https://creativecommons.org/licenses/by/2.0) | [Wikimedia Commons](https://commons.wikimedia.org/wiki/File:Lower_Seletar_Reservoir_-_Clearing_Up_(281040109).jpg) |
| `assets/routes/rail-corridor-central-1.webp` | Rail Corridor Central | Palmpilot99 | [CC BY-SA 3.0](https://creativecommons.org/licenses/by-sa/3.0) | [Wikimedia Commons](https://commons.wikimedia.org/wiki/File:Bukit_Timah_railway_station_following_closure_-_long_shot.jpg) |
| `assets/routes/rail-corridor-central-2.webp` | Rail Corridor Central | LN9267 | [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0) | [Wikimedia Commons](https://commons.wikimedia.org/wiki/File:Rail_Corridor_-_Bukit_Timah_Railway_Station_08-08-2025(15).jpg) |
| `assets/routes/jurong-lake-gardens-1.webp` | Jurong Lake Gardens (Lakeside) | cattan2011 | [CC BY 2.0](https://creativecommons.org/licenses/by/2.0) | [Wikimedia Commons](https://commons.wikimedia.org/wiki/File:Jurong_Lake_Gardens_-_Flickr_-_cattan2011.jpg) |
| `assets/routes/west-coast-park-coastal-1.webp` | West Coast Park Coastal Path | Leongyy02 | [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0) | [Wikimedia Commons](https://commons.wikimedia.org/wiki/File:Coastal_view_of_West_Coast_Park,_Singapore,_2_May_2022.jpg) |
| `assets/routes/clementi-stadium-track-1.webp` | Clementi Stadium Track | Wzhkevin | [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0) | [Wikimedia Commons](https://commons.wikimedia.org/wiki/File:Clementi_Stadium_with_The_Parc_condominium_in_the_background_-_2022-04-24.jpg) |
| `assets/routes/jurong-west-stadium-track-1.webp` | Jurong West Stadium Track | Leejiaxin96 | [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0) | [Wikimedia Commons](https://commons.wikimedia.org/wiki/File:Jurong_West_Stadium.jpg) |

## Exercise animations

The clips in `assets/exercises/` were rendered for Otterly Fit in Blender 4.5. The bodies, skin, hair, T-shirt and shoes come from
the MakeHuman Community asset packs (`makehuman_system_assets_cc0`, `shirts01_cc0`), released under
[CC0 1.0](https://creativecommons.org/publicdomain/zero/1.0/), built with MPFB2. The gym equipment, shorts, leggings, poses and
muscle highlights are original work.

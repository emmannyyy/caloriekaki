# NOTICE & ATTRIBUTIONS — CalorieKaki

CalorieKaki bundles a local Singapore food nutrition index (`src/data/sgFoodIndex.json`)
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
trademarks remain the property of their respective owners; CalorieKaki is not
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
weights written for CalorieKaki. Nutrition per 100 g of each ingredient comes from:

- **USDA FoodData Central, FNDDS (survey foods), October 2024.** U.S. Department of Agriculture, Agricultural
  Research Service. Public domain. https://fdc.nal.usda.gov
- **HPB SG FoodID**, under the terms and attribution above.

These are estimates, shown as such in the app. On dishes that HPB also publishes, the method was about 20% off on
average (`scripts/food-data/method-check.txt`).

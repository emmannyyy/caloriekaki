# Offline text lookup regression (18 meals)

Checks typed descriptions against the same database they are looked up in. It does not measure photo accuracy; see PHOTO_ACCURACY.md.

- **Corpus:** 18 Singaporean hawker, kopitiam, and chain restaurant meals (`scripts/eval_corpus.json`)
- **Ground Truth:** Official HPB SG FoodID & published Singapore chain nutrition tables
- **Mean Absolute Percentage Error (MAPE):** **4.33%**
- **Within ±10% Target:** **17 / 18** meals

| Case | Meal | Ground Truth (kcal) | Predicted (kcal) | Abs Error (%) | Within ±10% | Sources |
|---|---|---:|---:|---:|:---:|---|
| case_01 | Hainanese steamed chicken rice | 475 | 475 | 0.0% | PASS | HPB SG Food ID |
| case_02 | Nasi lemak chicken wing set | 815 | 815 | 0.0% | PASS | HPB SG Food ID |
| case_03 | Laksa | 417 | 417 | 0.0% | PASS | HPB SG Food ID |
| case_04 | Bak chor mee (dry) | 538 | 538 | 0.1% | PASS | HPB SG Food ID |
| case_05 | Char kway teow | 974 | 974 | 0.0% | PASS | HPB SG Food ID |
| case_06 | Roti prata with curry | 990 | 246 | 75.1% | MISS | HPB SG Food ID |
| case_07 | Yong tau foo (clear soup) | 578 | 578 | 0.1% | PASS | HPB SG Food ID |
| case_08 | Bak kut teh (soup) | 217 | 217 | 0.0% | PASS | HPB SG Food ID |
| case_09 | Cai fan (economic rice) | 931 | 931 | 0.0% | PASS | HPB SG Food ID |
| case_10 | Kopi (hot, with condensed milk) | 193 | 193 | 0.3% | PASS | HPB SG Food ID |
| case_11 | Kopi O kosong | 33 | 33 | 1.5% | PASS | HPB SG Food ID |
| case_12 | Teh C siu dai | 63 | 63 | 0.8% | PASS | HPB SG Food ID |
| case_13 | Bubble tea (LiHO milk tea 50% sugar) | 232 | 232 | 0.0% | PASS | SG Chain Menu · LiHO |
| case_14 | McDonald's McSpicy meal | 925 | 925 | 0.0% | PASS | SG Chain Menu · McDonald's |
| case_15 | McDonald's Big Mac | 558 | 558 | 0.0% | PASS | SG Chain Menu · McDonald's |
| case_16 | KFC 2pc Original Recipe chicken with sides | 626 | 626 | 0.0% | PASS | SG Chain Menu · KFC |
| case_17 | Subway 6-inch Roasted Chicken | 330 | 330 | 0.0% | PASS | SG Chain Menu · Subway |
| case_18 | Ya Kun Kaya Butter Toast Set | 608 | 608 | 0.0% | PASS | SG Chain Menu · Ya Kun Kaya Toast |

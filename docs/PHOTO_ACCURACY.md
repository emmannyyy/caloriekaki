# Photo scan accuracy

Measured 22 Dec 2026 with `scripts/photo-eval/run.mjs`: the app's real analyzer, the live backend, an ordinary trial session.

## Weighed meals (the number to quote)

60 plates from the Nutrition5k test split (every ingredient weighed; CC BY 4.0), drawn at random and used once, after all tuning was finished.

| | Before | After |
|---|---:|---:|
| Mean calorie error | 33.9% | **26.4%** |
| Median calorie error | 27.4% | 23.6% |
| Within 20% of the true value | 33% | 40% |
| True value inside the range shown | 25% | 68% |
| Median scan time | 2.7 s | 2.3 s |

Re-run after the 130 regional dishes were added: 26.0% on the same 60 meals (a regression check, no longer unseen).

Paired difference: -7.5 points (95% bootstrap interval -14.6 to -1.1).

"Before" is commit `14991ce` against the updated backend.

## Singapore dishes (weaker evidence)

16 Wikimedia Commons photos compared with HPB's standard serving: 15.5% mean error. The plates were never weighed, and the app itself uses HPB servings, so this mainly shows that dishes are recognised. It does not measure portion accuracy. These photos were also used for tuning.

## Models available on customers' own plans

Same prompt and code, 22 Dec 2026. Token Pass and OpenCode Go include these two but not Gemini Flash-Lite.

| Model | 60 weighed meals | 16 local dishes vs HPB servings | Median time |
|---|---:|---:|---:|
| Gemini 3.5 Flash-Lite (our default) | 26.0% | 18.9% | 2.1 s |
| GLM-5.3-Flash (first choice on both plans) | 29.1% | 43.6% | 3.3 s |
| DeepSeek V4.1 Flash (backup) | 34.0% | 38.1% | 3.1 s |

`scripts/photo-eval/replay.mjs` re-scores saved results after a matching change, with no API calls.

## Known limits

- Nutrition5k is Californian cafeteria food. There is no weighed Singapore set yet; this is the most useful thing to build next.
- Most of the remaining error is portion size, hidden oil or dressing, and look-alike foods.
- Estimates run about 8% low on average.
- `ACCURACY_BENCHMARK.md` tests offline text lookup against the same database it reads from. It says nothing about photos.

## What was tried and not kept

- DeepSeek V4.1 Flash and GLM-5.3 Flash for photos: slower and less accurate than Gemini 3.5 Flash Lite as our default.
- Averaging two or three models: no gain.
- Asking for low-effort reasoning: the provider reported 0 reasoning tokens, so it had no effect. The scores above are from the pipeline alone.
- A flat correction for hidden oil: made errors worse.

# Apple Health

What the app reads, what it writes, and where the code is. Everything read stays on the phone.

## Reads

Asked for in one sheet, when someone taps **Connect** or **See more from Apple Health**. Never on launch.

| For | Types |
| --- | --- |
| Heart | resting heart rate, heart rate variability (SDNN), VO₂ max, walking heart rate, one-minute heart rate recovery, heart rate |
| Sleep | sleep analysis with stages, breathing rate, blood oxygen, sleeping wrist temperature |
| Body | weight, body fat, lean mass, waist |
| Movement | steps, exercise minutes, active energy, walking and running distance |
| Training | workouts and their routes |

Apple never says whether reading was refused: it looks the same as no data. The app says "no data", never "you denied it".

From iOS 27 people can also share only recent history. Older workouts then simply stop coming back, so an imported session is removed only when it ended after the earliest workout Health still returns, and after the date Apple reports as readable when that call is available.

## Writes

- **Workouts** logged here, with distance and calories. Runs recorded here also get their route and real times.
- **Meals and typed weights**, only after someone turns on the switch under *Watch and Apple Health*. It has its own permission sheet. It starts from that day and never fills in the past.

A meal is written as separate records: energy, protein, carbs and fat, plus fibre, sugar and sodium when at least 90% of the meal (by calories) has a known figure. A part-total would look like a low number. The meal's name goes with it.

Every record has a fixed sync name (`otterlyfit:meal:<id>:<nutrient>`) and a rising version, so Apple Health replaces it instead of adding another, even after a reinstall. After any change, `healthFood.ts` compares the log with what was last written and fixes the difference. That one comparison covers edits, deletes, moves between days, retries after a locked phone, and meals planned for later.

- A weight that came from Health is marked `source: 'health'` and never written back. Our own weights are skipped when reading.
- Turning the switch off asks whether to keep or remove what was added. Disconnecting and *Delete all data* leave Health as it is.
- In testing on iOS 26, asking for only one of reading and writing a type dropped the other. Apple doesn't document this. Weight is both read and written, so it is always asked for both ways once food is on. See `accessList` in `health.ts`.

## Rules for the numbers

- **Days** are Singapore days. A night belongs to the day the person woke up.
- **Usual range**: the median of the last 28 days, today left out, plus or minus 1.5 typical spreads. It needs 14 days. "Far" is 3 spreads. HRV uses a log scale. Each measure has a smallest width so a very steady person isn't told off for one beat.
- **One device at a time.** A watch and a ring disagree, so the device with the most days this month is used, and an older one only fills in the time before it. Steps, energy and exercise use Apple's own totals, which count a walk once.
- **HRV** compares overnight readings with overnight readings when there are enough of them.
- **Sleep**: time asleep only. The longest sleep of the day is the night and shorter ones are naps. Awake for over two hours starts a new sleep. Sleep also keeps to one device, and a night it saw less than 70% of (next to another device) is left out rather than shown as a short one.
- **Garmin** shares heart rate all day but no HRV or VO₂ max, and possibly no resting heart rate. When there's no recent resting value, the lowest half-hour average during sleep is used, under its own name: *Lowest heart rate asleep*.
- **Exercise calories.** A figure from the watch always wins. Without one it's MET × weight, less this person's own resting burn (height, age, sex, weight), using their newest weight. Runs use the ACSM equations. Coach only uses the typed plan.
- **Daily burn from a watch** (`features/body/burn.ts`): active calories over the last 14 finished days plus resting burn, once 7 worn days exist. It is shown beside the plan's figure and never changes a goal by itself, because wrist devices are commonly 10 to 40% off.
- **This week** covers the last 7 finished days. Each sentence has a minimum number of days and never says one thing caused another.
- There is no recovery or readiness score.

## Where it is

| File | Job |
| --- | --- |
| `src/services/health.ts` | permissions, today's numbers, workouts in and out |
| `src/services/healthMerge.ts` | one entry when a watch and a person log the same session |
| `src/services/healthSync.ts` | one look at Health: workouts and weigh-ins into the log |
| `src/services/healthRun.ts` | one GPS run: heart rate during it, route and times written |
| `src/services/healthFood.ts`, `healthWriter.ts` | meals and weight: the comparison, and the writing |
| `src/context/useHealth.ts` | when all of this runs |
| `src/features/body/` | the Body view. `reader.ts` queries, `history.ts`, `sleep.ts`, `baseline.ts`, `today.ts` and `week.ts` are pure |

Body history lives in memory only and is read again each time. A year is read as one bucket per day. Sleep has no such buckets, so 37 nights are read first and older ones only when a longer chart is opened. It isn't read again within 15 minutes on the same day, or within 2 minutes while last night is still missing. **Update now** always reads.

## Backups

What a watch measured during a run (`running-health.json`) sits in `Documents/health-private/`, a folder marked to stay out of iCloud and computer backups, or in the cache if iOS won't confirm the mark. The run itself, with its route and splits, is backed up. Today's Health numbers are never written to disk.

Imported workouts live in a separate database (`Documents/health-private/workouts/health-workouts.db`, excluded from iCloud and Android backups along with its `-wal` and `-shm` files). Health-imported weigh-ins live in Keychain with `THIS_DEVICE_ONLY`. Hand-logged workouts and hand-typed weigh-ins stay backed up like the rest of the diary.

## Privacy test

`__tests__/healthPrivacy.test.ts` follows the imports of every file that talks to a server or an AI and fails if one can reach Health data. Workouts linked to Health are left out of what Coach is sent (`src/ai/coachWorkouts.ts`).

## Looking at it without a watch

Bundle `src/features/body/dev/entry.ts` instead of `index.ts`, then open `otterlyfit://train?sample=garmin`. The people are in `dev/samples.ts`: a full Apple Watch year, a rough morning, Garmin, WHOOP, iPhone only, a four-day-old watch, a watch that hasn't synced, and nothing. The app's own entry never loads these, and the privacy test checks that.

## Where people connect

Onboarding has its own page after the routine (`HealthIntro`), Today shows a card until it is connected or closed (`HealthPrompt`), and Profile, Train and the energy sheet always offer it.

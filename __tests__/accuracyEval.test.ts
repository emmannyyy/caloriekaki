import { describe, it, expect } from '@jest/globals';
import { analyzeMealStream } from '../src/ai/analyzer';
import { searchSgFoodDb, lookupChainMenu } from '../src/services/foodSearch';
import { lookupBarcode } from '../src/services/barcode';
import { InMemoryRepository } from '../src/db/repository';
import type { StreamEvent } from '../src/types';

// eslint-disable-next-line @typescript-eslint/no-var-requires
const fs = require('fs');
// eslint-disable-next-line @typescript-eslint/no-var-requires
const path = require('path');
// eslint-disable-next-line @typescript-eslint/no-var-requires
const corpus: EvalCase[] = require('../scripts/eval_corpus.json');

interface EvalCase {
  id: string;
  name: string;
  mealType: 'breakfast' | 'lunch' | 'dinner' | 'snack';
  description: string;
  components: Array<{
    foodId: string;
    name: string;
    query: string;
    portionLabel: string;
    portionMultiplier: number;
    grams: number;
    calories: number;
    proteinG: number;
    carbsG: number;
    fatG: number;
    source: string;
  }>;
  groundTruth: {
    calories: number;
    proteinG: number;
    carbsG: number;
    fatG: number;
    source: string;
  };
}

describe('Singapore 18-Meal Calorie Accuracy Benchmark (HPB + SG Chains)', () => {
  it('achieves <= 10% MAPE across all 18 Singapore hawker, kopitiam, and chain meals', async () => {
    expect(corpus.length).toBe(18);
    const repo = new InMemoryRepository();
    const toolDeps = {
      searchSgFoodDb: async (query: string, limit?: number) => searchSgFoodDb(query, limit),
      lookupChainMenu: async (chainName: string, itemQuery: string) =>
        lookupChainMenu(chainName, itemQuery),
      lookupBarcode: async (barcode: string) => {
        const item = await lookupBarcode(barcode);
        return item ? [item] : [];
      },
      logMeal: async (input: unknown) => input,
      getDailySummary: (dateKey?: string) => repo.getDailySummary(dateKey ?? '2026-12-21'),
    };

    const rows: Array<{
      id: string;
      name: string;
      gtKcal: number;
      predKcal: number;
      errPct: number;
      within10: boolean;
      sources: string;
    }> = [];

    for (const tc of corpus) {
      const promptText =
        tc.components.length > 1
          ? tc.components.map((c) => c.query).join(' + ')
          : tc.components[0]?.query ?? tc.name;

      const events: StreamEvent[] = [];
      const draft = await analyzeMealStream(
        { text: promptText, mealType: tc.mealType },
        { mode: 'local_heuristic' },
        toolDeps,
        (ev) => events.push(ev),
      );

      const gt = tc.groundTruth.calories;
      const pred = draft.totalCalories;
      const errPct = gt > 0 ? (Math.abs(pred - gt) / gt) * 100 : 0;
      const sources = Array.from(new Set(draft.items.map((i) => i.sourceLabel))).join(', ');

      rows.push({
        id: tc.id,
        name: tc.name,
        gtKcal: Math.round(gt),
        predKcal: Math.round(pred),
        errPct: Number(errPct.toFixed(1)),
        within10: errPct <= 10.0,
        sources,
      });

      expect(events.some((e) => e.type === 'final_meal')).toBe(true);
    }

    const mape = rows.reduce((s, r) => s + r.errPct, 0) / rows.length;
    const passCount = rows.filter((r) => r.within10).length;

    const mdLines = [
      '# Offline text lookup regression (18 meals)',
      '',
      'Checks typed descriptions against the same database they are looked up in. It does not measure photo accuracy; see PHOTO_ACCURACY.md.',
      '',
      `- **Corpus:** 18 Singaporean hawker, kopitiam, and chain restaurant meals (\`scripts/eval_corpus.json\`)`,
      `- **Ground Truth:** Official HPB SG FoodID & published Singapore chain nutrition tables`,
      `- **Mean Absolute Percentage Error (MAPE):** **${mape.toFixed(2)}%**`,
      `- **Within ±10% Target:** **${passCount} / ${rows.length}** meals`,
      '',
      '| Case | Meal | Ground Truth (kcal) | Predicted (kcal) | Abs Error (%) | Within ±10% | Sources |',
      '|---|---|---:|---:|---:|:---:|---|',
      ...rows.map(
        (r) =>
          `| ${r.id} | ${r.name} | ${r.gtKcal} | ${r.predKcal} | ${r.errPct.toFixed(1)}% | ${r.within10 ? 'PASS' : 'MISS'} | ${r.sources} |`,
      ),
      '',
    ];

    const docsDir = path.resolve(process.cwd(), 'docs');
    fs.mkdirSync(docsDir, { recursive: true });
    fs.writeFileSync(path.join(docsDir, 'ACCURACY_BENCHMARK.md'), mdLines.join('\n'), 'utf8');

    expect(mape).toBeLessThanOrEqual(10);
    expect(passCount).toBeGreaterThanOrEqual(15);
  });
});

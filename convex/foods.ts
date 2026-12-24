import { internalMutation, internalQuery } from './_generated/server';
import { v } from 'convex/values';
import { withPackagedDrink } from '../src/services/packagedDrinks';
import type { SgFoodItem } from '../src/types';

const foodValidator = v.object({
  foodId: v.string(),
  name: v.string(),
  searchText: v.string(),
  aliases: v.array(v.string()),
  category: v.string(),
  servingDesc: v.string(),
  servingGrams: v.number(),
  calories: v.number(),
  proteinG: v.number(),
  carbsG: v.number(),
  fatG: v.number(),
  fiberG: v.optional(v.number()),
  sodiumMg: v.optional(v.number()),
  sugarG: v.optional(v.number()),
  source: v.string(),
  chainName: v.optional(v.string()),
  sourceUrl: v.optional(v.string()),
});

export const searchFoods = internalQuery({
  args: {
    query: v.string(),
    chainName: v.optional(v.string()),
    limit: v.optional(v.number()),
  },
  handler: async (ctx, args) => {
    const limit = Math.min(Math.max(args.limit ?? 10, 1), 50);
    const trimmed = args.query.trim();
    if (!trimmed) {
      return await ctx.db.query('sg_foods').take(limit);
    }

    const results = await ctx.db
      .query('sg_foods')
      .withSearchIndex('search_sg_foods', (q) => {
        const base = q.search('searchText', trimmed);
        return args.chainName ? base.eq('chainName', args.chainName) : base;
      })
      .take(limit);

    const foods = results.map((doc) => ({
      id: doc.foodId,
      name: doc.name,
      aliases: doc.aliases,
      category: doc.category,
      servingDesc: doc.servingDesc,
      servingGrams: doc.servingGrams,
      calories: doc.calories,
      proteinG: doc.proteinG,
      carbsG: doc.carbsG,
      fatG: doc.fatG,
      fiberG: doc.fiberG,
      sodiumMg: doc.sodiumMg,
      sugarG: doc.sugarG,
      source: doc.source as SgFoodItem['source'],
      chainName: doc.chainName,
      sourceUrl: doc.sourceUrl,
    }));
    return args.chainName ? foods : withPackagedDrink(trimmed, foods, limit);
  },
});

export const upsertFoodsBatch = internalMutation({
  args: {
    items: v.array(foodValidator),
  },
  handler: async (ctx, args) => {
    let inserted = 0;
    let updated = 0;
    for (const item of args.items) {
      const existing = await ctx.db
        .query('sg_foods')
        .withIndex('by_food_id', (q) => q.eq('foodId', item.foodId))
        .first();
      if (existing) {
        await ctx.db.patch(existing._id, item);
        updated += 1;
      } else {
        await ctx.db.insert('sg_foods', item);
        inserted += 1;
      }
    }
    return { inserted, updated };
  },
});

export const getStats = internalQuery({
  args: {},
  handler: async (ctx) => {
    const hpb = await ctx.db
      .query('sg_foods')
      .withIndex('by_source', (q) => q.eq('source', 'hpb_sg_foodid'))
      .collect();
    const chains = await ctx.db
      .query('sg_foods')
      .withIndex('by_source', (q) => q.eq('source', 'sg_chain'))
      .collect();
    return {
      totalItems: hpb.length + chains.length,
      hpbCount: hpb.length,
      chainCount: chains.length,
    };
  },
});

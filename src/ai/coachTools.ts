/**
 * Kaki's tools, as the AI sees them. The server sends its own copy of this list,
 * so this file must stay free of phone-only imports.
 */
import { VALID_MEAL_TYPES } from './tools';

export interface CoachJsonSchema {
  type: 'object' | 'array' | 'string' | 'number' | 'integer' | 'boolean';
  description?: string;
  properties?: Record<string, CoachJsonSchema>;
  required?: string[];
  items?: CoachJsonSchema;
  enum?: string[];
  minimum?: number;
  maximum?: number;
  additionalProperties?: boolean;
}

export interface OpenAiCoachTool {
  type: 'function';
  function: {
    name: string;
    description: string;
    parameters: CoachJsonSchema;
  };
}

export const COACH_TOOL_DEFINITIONS: OpenAiCoachTool[] = [
  {
    type: 'function',
    function: {
      name: 'search_sg_food_db',
      description:
        'Search the Singapore food database (HPB SG Food ID, local hawker/kopitiam items and chain menus) for calories, macros, serving size and food id. Always use before logging or estimating food.',
      parameters: {
        type: 'object',
        properties: {
          query: { type: 'string', description: 'Food or drink query, e.g. "chicken rice", "kopi o kosong".' },
          limit: { type: 'integer', description: 'Max matches (1-12, default 5).', minimum: 1, maximum: 12 },
        },
        required: ['query'],
        additionalProperties: false,
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'log_meal',
      description: 'Log a meal with its itemized calories and macros into the user diary.',
      parameters: {
        type: 'object',
        properties: {
          title: { type: 'string', description: 'Short meal title.' },
          meal_type: {
            type: 'string',
            enum: [...VALID_MEAL_TYPES],
            description: 'breakfast, lunch, dinner or snack.',
          },
          date_key: { type: 'string', description: 'Optional YYYY-MM-DD (SGT); defaults to today.' },
          notes: { type: 'string' },
          cost_sgd: {
            type: 'number',
            description:
              'Optional meal cost in Singapore dollars (SGD), e.g. 5.5 for "$5.50" or "five fifty".',
          },
          items: {
            type: 'array',
            description: 'Meal components with calories and macros.',
            items: {
              type: 'object',
              properties: {
                name: { type: 'string' },
                matchedFoodId: { type: 'string' },
                portionLabel: { type: 'string' },
                grams: { type: 'number' },
                calories: { type: 'number' },
                proteinG: { type: 'number' },
                carbsG: { type: 'number' },
                fatG: { type: 'number' },
                source: { type: 'string' },
                uncertaintyPct: { type: 'number' },
              },
              required: ['name', 'calories'],
            },
          },
        },
        required: ['title', 'meal_type', 'items'],
        additionalProperties: false,
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'update_meal',
      description:
        'Change a meal that is already in the diary: rename it, move it to another meal type or date, or replace its items. Get meal_id from get_daily_summary first. When changing one item, send the full item list.',
      parameters: {
        type: 'object',
        properties: {
          meal_id: { type: 'string', description: 'The id of the meal from get_daily_summary.' },
          title: { type: 'string' },
          meal_type: { type: 'string', enum: [...VALID_MEAL_TYPES] },
          date_key: { type: 'string', description: 'YYYY-MM-DD (SGT).' },
          items: {
            type: 'array',
            description: 'Complete replacement item list.',
            items: {
              type: 'object',
              properties: {
                name: { type: 'string' },
                grams: { type: 'number' },
                calories: { type: 'number' },
                proteinG: { type: 'number' },
                carbsG: { type: 'number' },
                fatG: { type: 'number' },
              },
              required: ['name', 'calories'],
            },
          },
        },
        required: ['meal_id'],
        additionalProperties: false,
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'delete_meal',
      description:
        'Remove a meal from the diary. Use when the user says a log was wrong, unwanted or a duplicate. Get meal_id from get_daily_summary first.',
      parameters: {
        type: 'object',
        properties: { meal_id: { type: 'string', description: 'The id of the meal from get_daily_summary.' } },
        required: ['meal_id'],
        additionalProperties: false,
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'delete_workout',
      description: 'Remove a logged workout. Get workout_id from get_daily_summary first.',
      parameters: {
        type: 'object',
        properties: { workout_id: { type: 'string' } },
        required: ['workout_id'],
        additionalProperties: false,
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'get_daily_summary',
      description:
        "Get today's (or a given SGT date's) logged calories, macros, remaining budget, and each meal and workout with its id.",
      parameters: {
        type: 'object',
        properties: {
          date_key: { type: 'string', description: 'Optional YYYY-MM-DD (SGT); defaults to today.' },
        },
        additionalProperties: false,
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'log_habit',
      description: 'Change a daily habit count such as water glasses, protein or kosong drinks. Use a negative delta to undo.',
      parameters: {
        type: 'object',
        properties: {
          habit: { type: 'string', description: 'Habit name or id, e.g. "water", "protein", "kosong".' },
          delta: { type: 'number', description: 'Amount to add (default 1); negative to take away.' },
          date_key: { type: 'string', description: 'Optional YYYY-MM-DD (SGT).' },
        },
        required: ['habit'],
        additionalProperties: false,
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'log_workout',
      description:
        'Log a workout session (run, gym, HYROX, BFT, Revel, F45, IPPT, walk, cycle, etc.) with duration and optional calories burned.',
      parameters: {
        type: 'object',
        properties: {
          title: { type: 'string' },
          activity_type: {
            type: 'string',
            enum: ['run', 'gym', 'hyrox', 'bft', 'revel', 'f45', 'ippt', 'walk', 'cycle', 'swim', 'other'],
          },
          duration_min: { type: 'number' },
          calories_burned: { type: 'number' },
          date_key: { type: 'string' },
          notes: { type: 'string' },
        },
        required: ['activity_type'],
        additionalProperties: false,
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'update_goals',
      description: 'Update the user daily calorie, macro, water or goal-mode targets.',
      parameters: {
        type: 'object',
        properties: {
          calories_kcal: { type: 'number' },
          protein_g: { type: 'number' },
          carbs_g: { type: 'number' },
          fat_g: { type: 'number' },
          water_ml: { type: 'number' },
          goal_mode: { type: 'string', enum: ['cut', 'maintain', 'bulk'] },
        },
        additionalProperties: false,
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'save_memory',
      description:
        'Save a lasting fact about the user (preference, allergy, schedule, goal or note) so future coaching remembers it.',
      parameters: {
        type: 'object',
        properties: {
          category: {
            type: 'string',
            enum: ['preference', 'allergy', 'schedule', 'goal', 'note'],
          },
          content: { type: 'string', description: 'Short fact, e.g. "Allergic to peanuts".' },
        },
        required: ['category', 'content'],
        additionalProperties: false,
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'forget_memory',
      description: 'Forget a previously saved memory by id or matching text.',
      parameters: {
        type: 'object',
        properties: {
          memory_id: { type: 'string' },
          query: { type: 'string', description: 'Text to match against saved memories.' },
        },
        additionalProperties: false,
      },
    },
  },
];

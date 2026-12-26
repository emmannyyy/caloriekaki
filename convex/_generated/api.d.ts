/* eslint-disable */
/**
 * Generated `api` utility.
 *
 * THIS CODE IS AUTOMATICALLY GENERATED.
 *
 * To regenerate, run `npx convex dev`.
 * @module
 */

import type * as ai from "../ai.js";
import type * as aiRequest from "../aiRequest.js";
import type * as attest from "../attest.js";
import type * as attestVerify from "../attestVerify.js";
import type * as core from "../core.js";
import type * as crons from "../crons.js";
import type * as foods from "../foods.js";
import type * as http from "../http.js";
import type * as limits from "../limits.js";
import type * as purchases from "../purchases.js";
import type * as referrals from "../referrals.js";
import type * as testerCode from "../testerCode.js";
import type * as testers from "../testers.js";

import type {
  ApiFromModules,
  FilterApi,
  FunctionReference,
} from "convex/server";

declare const fullApi: ApiFromModules<{
  ai: typeof ai;
  aiRequest: typeof aiRequest;
  attest: typeof attest;
  attestVerify: typeof attestVerify;
  core: typeof core;
  crons: typeof crons;
  foods: typeof foods;
  http: typeof http;
  limits: typeof limits;
  purchases: typeof purchases;
  referrals: typeof referrals;
  testerCode: typeof testerCode;
  testers: typeof testers;
}>;

/**
 * A utility for referencing Convex functions in your app's public API.
 *
 * Usage:
 * ```js
 * const myFunctionReference = api.myModule.myFunction;
 * ```
 */
export declare const api: FilterApi<
  typeof fullApi,
  FunctionReference<any, "public">
>;

/**
 * A utility for referencing Convex functions in your app's internal API.
 *
 * Usage:
 * ```js
 * const myFunctionReference = internal.myModule.myFunction;
 * ```
 */
export declare const internal: FilterApi<
  typeof fullApi,
  FunctionReference<any, "internal">
>;

export declare const components: {};

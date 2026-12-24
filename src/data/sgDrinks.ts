import type { SgFoodItem } from '../types';

/** Pack sizes in ml. The first one listed is used when nobody says which. */
export type DrinkPacks = Partial<Record<'can' | 'bottle' | 'packet' | 'glass', number>>;

export interface PackagedDrink {
  /** `servingGrams` is ml: for drinks the two are close enough to treat as one. */
  item: SgFoodItem;
  packs: DrinkPacks;
  /** Label values per ml, unrounded, so big bottles don't multiply a rounding error. */
  perMl: Pick<SgFoodItem, 'calories' | 'proteinG' | 'carbsG' | 'fatG' | 'sugarG' | 'sodiumMg'>;
}

/** Copied off the label at its own serving size: ml, kcal, protein, carbs, fat, sugar g, sodium mg. */
type Label = [ml: number, kcal: number, protein: number, carbs: number, fat: number, sugar?: number, sodium?: number];

const round1 = (value: number) => Math.round(value * 10) / 10;
const COKE_SG = 'https://www.coca-cola.com/sg/en/brands/';
const FAIRPRICE = 'https://www.fairprice.com.sg/product/';

const CAN: DrinkPacks = { can: 320, bottle: 500 };
const TEA: DrinkPacks = { bottle: 500, can: 300, packet: 250 };
const COFFEE_CAN: DrinkPacks = { can: 240 };
const CARTON: DrinkPacks = { packet: 200, glass: 200 };

export const packLabel = (pack: string, ml: number) => `1 ${pack} (${ml} ml)`;

function drink(brand: string, id: string, name: string, aliases: string[], packs: DrinkPacks, label: Label, sourceUrl: string): PackagedDrink {
  const [labelMl, kcal, protein, carbs, fat, sugar, sodium] = label;
  const [pack, ml] = Object.entries(packs)[0];
  const per = (value: number) => round1((value / labelMl) * ml);
  const perMl = (value?: number) => (value === undefined ? undefined : value / labelMl);
  return {
    packs,
    perMl: {
      calories: kcal / labelMl, proteinG: protein / labelMl, carbsG: carbs / labelMl, fatG: fat / labelMl,
      sugarG: perMl(sugar), sodiumMg: perMl(sodium),
    },
    item: {
      id: `drink_${id}`,
      name,
      aliases,
      category: 'Packaged drinks',
      servingDesc: packLabel(pack, ml),
      servingGrams: ml,
      calories: per(kcal),
      proteinG: per(protein),
      carbsG: per(carbs),
      fatG: per(fat),
      ...(sugar === undefined ? {} : { sugarG: per(sugar) }),
      ...(sodium === undefined ? {} : { sodiumMg: per(sodium) }),
      source: 'sg_chain',
      chainName: brand,
      sourceUrl,
    },
  };
}

/**
 * Bottled, canned and packet drinks, from Singapore labels only (brand site or FairPrice, read 24 Dec 2026).
 *
 * Singapore recipes lost a lot of sugar and shop pages often still show the old table. A page was
 * skipped when its sugar was too high for the Nutri-Grade printed beside it (A: 1 g, B: 5 g,
 * C: 10 g per 100 ml, not counting milk sugar). Never fill a gap from memory.
 */
export const PACKAGED_DRINKS: PackagedDrink[] = [
  // Coca-Cola Singapore
  drink('Coca-Cola', 'coke_less_sugar', 'Coca-Cola Original Taste Less Sugar', ['coke less sugar', 'coca cola less sugar', 'coke original taste'], CAN, [100, 19, 0, 4.6, 0, 4.6, 2], `${FAIRPRICE}coca-cola-original-taste-less-sugar-500ml-431411`),
  drink('Coca-Cola', 'coke_classic', 'Coca-Cola Classic', ['coke', 'coca cola', 'coke classic'], CAN, [100, 42, 0, 10.6, 0, 10.6, 2], `${COKE_SG}coca-cola`),
  drink('Coca-Cola', 'coke_zero', 'Coca-Cola Zero Sugar', ['coke zero', 'coke zero sugar'], CAN, [100, 0, 0, 0, 0, 0, 6], `${COKE_SG}coca-cola`),
  drink('Coca-Cola', 'coke_light', 'Coca-Cola Light', ['coke light', 'diet coke'], CAN, [100, 0, 0, 0, 0, 0, 6], `${COKE_SG}coca-cola`),
  drink('Coca-Cola', 'coke_vanilla', 'Coca-Cola Vanilla', ['vanilla coke', 'coke vanilla'], CAN, [100, 19, 0, 4.6, 0, 4.6, 2], `${FAIRPRICE}bcrs-coca-cola-can-drink-vanilla-12-x-320ml-ctn-13280721`),
  drink('Sprite', 'sprite', 'Sprite', ['sprite lemon lime'], CAN, [100, 19, 0, 4.6, 0, 4.6, 11], `${COKE_SG}sprite`),
  drink('Sprite', 'sprite_zero', 'Sprite Zero Sugar', ['sprite zero', 'sprite lemon lime zero sugar'], CAN, [100, 0, 0, 0, 0, 0, 12], `${COKE_SG}sprite`),
  drink('Sprite', 'sprite_chill', 'Sprite Chill', [], CAN, [100, 19, 0, 4.8, 0, 4.5, 10], `${COKE_SG}sprite`),
  drink('Sprite', 'sprite_lemon', 'Sprite Lemon+', ['sprite lemon plus'], CAN, [100, 2, 0, 0.6, 0, 0, 22], `${COKE_SG}sprite`),
  drink('Fanta', 'fanta_orange', 'Fanta Orange', ['fanta'], CAN, [100, 19, 0, 4.6, 0, 4.6, 3], `${COKE_SG}fanta`),
  drink('Fanta', 'fanta_grape', 'Fanta Grape', [], CAN, [100, 19, 0, 4.6, 0, 4.6, 4], `${COKE_SG}fanta`),
  drink('Fanta', 'fanta_strawberry', 'Fanta Strawberry', [], CAN, [100, 19, 0, 4.6, 0, 4.6, 3], `${COKE_SG}fanta`),
  drink('A&W', 'aw_root_beer', 'A&W Sarsaparilla Root Beer', ['a&w root beer', 'a&w sarsaparilla', 'a&w sarsi'], CAN, [100, 19, 0, 4.7, 0, 4.7, 6], `${COKE_SG}a-and-w`),
  drink('Schweppes', 'schweppes_tonic', 'Schweppes Tonic Water', ['schweppes tonic', 'schweppes indian tonic water'], { can: 320 }, [320, 64, 0, 14.7, 0, 14.7, 35], `${COKE_SG}schweppes`),
  drink('Schweppes', 'schweppes_soda', 'Schweppes Soda Water', ['schweppes soda'], { can: 320 }, [320, 0, 0, 0, 0, 0, 54], `${COKE_SG}schweppes`),
  drink('Schweppes', 'schweppes_ginger_ale', 'Schweppes Dry Ginger Ale', ['schweppes ginger ale'], { can: 320 }, [320, 61, 0, 14.7, 0, 14.7, 45], `${COKE_SG}schweppes`),
  drink('Schweppes', 'schweppes_ginger_beer', 'Schweppes Ginger Beer', [], { bottle: 200 }, [200, 44, 0, 9.8, 0], `${COKE_SG}schweppes`),
  drink('Schweppes', 'schweppes_lemonade', 'Schweppes Lemonade', [], { bottle: 200 }, [200, 36, 0, 8.4, 0], `${COKE_SG}schweppes`),
  drink('Fuze Tea', 'fuze_jasmine', 'Fuze Tea Jasmine Green Tea', ['fuze jasmine green tea', 'fuze green tea jasmine'], TEA, [300, 51, 0, 12.9, 0, 12.3, 15], `${COKE_SG}fuze-tea`),
  drink('Fuze Tea', 'fuze_lemon', 'Fuze Tea Ice Lemon Tea', ['fuze lemon tea', 'fuze ice lemon tea'], TEA, [300, 51, 0, 12.9, 0, 12.9, 12], `${COKE_SG}fuze-tea`),
  drink('Fuze Tea', 'fuze_lychee', 'Fuze Tea Lychee Tea', ['fuze lychee tea', 'fuze lychee rose tea'], TEA, [300, 57, 0, 13.8, 0, 13.5], `${COKE_SG}fuze-tea`),
  drink('Fuze Tea', 'fuze_peach_mint', 'Fuze Tea Peach Mint Tea', ['fuze peach mint', 'fuze peach tea'], TEA, [300, 60, 0, 14.7, 0, 14.1, 21], `${COKE_SG}fuze-tea`),
  drink('Authentic Tea House', 'ayataka', 'Ayataka Japanese Green Tea No Sugar', ['ayataka', 'ayataka green tea', 'authentic tea house ayataka japanese green tea', 'authentic tea house green tea'], TEA, [100, 0, 0, 0, 0, 0, 8], `${COKE_SG}authentic-tea-house`),
  drink('Authentic Tea House', 'ath_oolong', 'Authentic Tea House Da Hong Pao Oolong Tea No Sugar', ['authentic tea house oolong tea', 'authentic tea house da hong pao oolong tea'], TEA, [100, 0, 0, 0, 0, 0, 8], `${COKE_SG}authentic-tea-house`),
  drink('Authentic Tea House', 'ath_jasmine', 'Authentic Tea House Jasmine Green Tea No Sugar', ['authentic tea house jasmine green tea'], TEA, [300, 0, 0, 0, 0, 0, 18], `${COKE_SG}authentic-tea-house`),
  drink('Authentic Tea House', 'ath_pu_erh', 'Authentic Tea House Pu Erh Tea', ['authentic tea house pu er tea'], TEA, [300, 15, 0, 0.3, 0, 0.3, 33], `${COKE_SG}authentic-tea-house`),

  // F&N
  drink('100PLUS', '100plus', '100PLUS Original', ['100plus', '100 plus isotonic drink'], { can: 325, bottle: 500 }, [100, 20, 0, 4.9, 0, undefined, 45], 'https://100plus.com.sg/products/100plus-original/'),
  drink('100PLUS', '100plus_zero', '100PLUS Zero Sugar', ['100plus zero', '100plus zero sugar original'], { can: 325, bottle: 500 }, [325, 0, 0, 0, 0, 0, 127], `${FAIRPRICE}bcrs-100-plus-zero-sugar-can-drink-original-24-x-325ml-ctn-12715191`),
  drink('F&N', 'fn_orange', 'F&N Outrageous Orange', ['f&n orange', 'f&n orange soda'], { can: 325, bottle: 500 }, [325, 65, 0, 15.9, 0, 15.9, 20], `${FAIRPRICE}da-f-n-slab-can-orange-325ml-12714914`),
  drink('F&N', 'fn_ice_cream_soda', 'F&N Cool Ice Cream Soda', ['f&n ice cream soda'], { can: 325, bottle: 500 }, [325, 65, 0, 15.9, 0, 15.9, 13], `${FAIRPRICE}da-f-n-ice-cream-soda-325ml-12714897`),
  // These three labels print energy in kJ.
  drink('F&N', 'fn_sarsi', 'F&N Sarsi', ['f&n sarsaparilla'], { can: 325, bottle: 500 }, [250, 202 / 4.184, 0, 11.9, 0], `${FAIRPRICE}bcrs-f-n-flavoured-bottle-drink-sarsi-1-5l-13281698`),
  drink('F&N', 'fn_grape', 'F&N Groovy Grape', ['f&n grape'], { can: 325, bottle: 500 }, [250, 185 / 4.184, 0, 10.9, 0], `${FAIRPRICE}bcrs-f-n-flavoured-bottle-drink-groovy-grape-1-5l-13281697`),
  drink('F&N', 'fn_cherryade', 'F&N Cheeky Cherryade', ['f&n cherryade', 'f&n cherry'], { can: 325, bottle: 500 }, [250, 185 / 4.184, 0, 10.9, 0], `${FAIRPRICE}bcrs-f-n-flavoured-bottle-drink-cheeky-cherryade-1-5l-13281696`),
  drink('F&N', 'fn_ice_mountain_sparkling', 'Ice Mountain Sparkling Water', ['ice mountain sparkling', 'ice mountain sparkling lemon', 'ice mountain sparkling grapefruit'], { can: 325 }, [325, 0, 0, 0, 0, undefined, 0], `${FAIRPRICE}bcrs-f-n-ice-mountain-sparkling-can-water-lemon-no-sugar-6-x-325ml-13281465`),
  drink('F&N', 'fn_soda_water', 'F&N Soda Water', [], { can: 325 }, [325, 0, 0, 0, 0, 0], `${FAIRPRICE}bcrs-f-n-can-drink-soda-water-slim-4-x-325ml-13281230`),
  drink('NutriSoy', 'nutrisoy_omega', 'NutriSoy Omega Soya Milk No Sugar Added', ['nutrisoy omega', 'nutrisoy omega no sugar'], CARTON, [250, 93, 10, 3, 4.5, 2, 8], `${FAIRPRICE}f-n-nutrisoy-high-calcium-fresh-soya-milk-omega-no-sugar-added-946ml-11160106`),

  // Other fizzy, energy and isotonic drinks
  drink('Pepsi', 'pepsi_black', 'Pepsi No Calorie', ['pepsi black', 'pepsi zero sugar', 'pepsi max'], CAN, [100, 0, 0, 0, 0, 0, 8], `${FAIRPRICE}pepsi-can-drink-no-calorie-4-x-320ml-13128832`),
  drink('Kickapoo', 'kickapoo_mango', 'Kickapoo Joy Tangy Mango', ['kickapoo mango', 'kickapoo tangy mango'], { can: 325, bottle: 500 }, [100, 21, 0, 5.2, 0, 4.8, 4], `${FAIRPRICE}bcrs-kickapoo-joy-bottle-drink-tangy-mango-1-5l-13281670`),
  drink('Red Bull', 'red_bull', 'Red Bull Energy Drink', ['red bull', 'red bull classic'], { can: 250 }, [250, 113, 0, 27, 0, 27], 'https://www.redbull.com/sg-en/energydrink/products/red-bull-energy-drink-ingredients-list'),
  drink('Red Bull', 'red_bull_sugarfree', 'Red Bull Sugarfree', ['red bull sugar free', 'red bull energy drink sugar free'], { can: 250 }, [250, 7, 0, 0, 0, 0], 'https://www.redbull.com/sg-en/energydrink/products/red-bull-sugarfree-ingredients-list'),
  drink('Pocari Sweat', 'pocari', 'Pocari Sweat', ['pocari', 'pocari sweat ion supply drink'], { bottle: 500, can: 330 }, [500, 118, 0, 29.5, 0, 29.5, 213], `${FAIRPRICE}pocari-sweat-isotonic-bottle-drink-4-x-500ml-12576170`),

  // Pokka
  drink('Pokka', 'pokka_lemon_tea', 'Pokka Ice Lemon Tea', ['pokka lemon tea'], TEA, [250, 100, 0, 25, 0, 24.3, 13], `${FAIRPRICE}bcrs-pokka-bottle-drink-ice-lemon-tea-500ml-13280947`),
  drink('Pokka', 'pokka_peach_tea', 'Pokka Ice Peach Tea', ['pokka peach tea'], TEA, [250, 88, 0, 22, 0, 22, 8], `${FAIRPRICE}bcrs-pokka-bottle-drink-peach-tea-1-5l-13280946`),
  drink('Pokka', 'pokka_jasmine_no_sugar', 'Pokka Jasmine Green Tea No Sugar', [], TEA, [250, 0, 0, 0, 0, 0, 18], `${FAIRPRICE}bcrs-pokka-bottle-drink-jasmine-green-tea-no-sugar-added-1-5l-13281257`),
  drink('Pokka', 'pokka_green_tea_no_sugar', 'Pokka Japanese Green Tea No Sugar', ['pokka green tea no sugar', 'pokka sencha no sugar'], TEA, [250, 0, 0, 0, 0, 0, 15], `${FAIRPRICE}bcrs-pokka-bottle-drink-japanese-green-tea-no-sugar-added-1-5l-13281065`),
  drink('Pokka', 'pokka_oolong', 'Pokka Oolong Tea No Sugar', ['pokka oolong tea', 'pokka oolong'], TEA, [300, 0, 0, 0, 0, 0, 15], `${FAIRPRICE}bcrs-pokka-can-drink-oolong-tea-no-sugar-added-12-x-300ml-13280708`),
  drink('Pokka', 'pokka_natsbee_lemon', 'Pokka Natsbee Honey Lemon', ['natsbee honey lemon', 'pokka honey lemon'], TEA, [100, 34, 0, 8.6, 0, 8, 11], `${FAIRPRICE}bcrs-pokka-bottle-drink-natsbee-honey-lemon-1-5l-13281275`),
  drink('Pokka', 'pokka_natsbee_yuzu', 'Pokka Natsbee Honey Yuzu', ['natsbee honey yuzu', 'pokka honey yuzu'], TEA, [250, 90, 0, 22.3, 0, 20, 33], `${FAIRPRICE}bcrs-pokka-natsbee-bottle-drink-honey-yuzu-1-5l-13281439`),
  drink('Pokka', 'pokka_milk_tea', 'Pokka Premium Milk Tea', ['pokka milk tea', 'pokka premium milk tea original'], { packet: 250, bottle: 500 }, [250, 105, 1.5, 20.8, 1.8, 19, 53], `${FAIRPRICE}pokka-premium-milk-tea-24s-x-250ml-12203032`),
  drink('Pokka', 'pokka_premium_milk_coffee', 'Pokka Premium Milk Coffee', [], { bottle: 500, can: 240 }, [100, 42, 1, 7.9, 0.7, 7.1, 46], `${FAIRPRICE}pokka-premium-milk-coffee-500ml-12715138`),
  drink('Pokka', 'pokka_mocha', 'Pokka Premium Mocha Coffee', ['pokka mocha', 'pokka premium mocha'], COFFEE_CAN, [240, 130, 3.4, 24.2, 2.2, 19, 67], `${FAIRPRICE}bcrs-pokka-coffee-can-drink-premium-mocha-6-x-240ml-13281343`),
  drink('Pokka', 'pokka_cappuccino', 'Pokka Premium Cappuccino Coffee', ['pokka premium cappuccino'], COFFEE_CAN, [240, 106, 2.4, 22.1, 1, 19.4, 86], `${FAIRPRICE}bcrs-pokka-coffee-can-drink-premium-cappuccino-6-x-240ml-13281463`),

  // Coffee, malt and Asian drinks
  drink('Nescafe', 'nescafe_original', 'Nescafe Milk Coffee Original', ['nescafe milk coffee'], COFFEE_CAN, [240, 99, 2.4, 18, 1.9], `${FAIRPRICE}bcrs-nescafe-milk-coffee-can-drink-original-6-x-240ml-13281018`),
  drink('Nescafe', 'nescafe_mocha', 'Nescafe Milk Coffee Mocha', ['nescafe mocha milk coffee'], COFFEE_CAN, [240, 99, 3.4, 17.5, 1.7], `${FAIRPRICE}bcrs-nescafe-milk-coffee-can-drink-mocha-6-x-240ml-13280973`),
  drink('Milo', 'milo_coffee_bottle', 'Milo Chocolate Malt Coffee Bottle Drink', [], { bottle: 500 }, [250, 145, 5, 22.5, 3.8, 12.5, 93], `${FAIRPRICE}bcrs-nestle-milo-chocolate-malt-bottle-drink-coffee-500ml-13281635`),
  drink('Jia Jia', 'jiajia_no_sugar', 'Jia Jia Herbal Tea No Sugar Added', ['jia jia no sugar', 'jia jia liang teh no sugar'], { can: 300 }, [100, 2, 0, 0.5, 0, 0, 2], `${FAIRPRICE}bcrs-jia-jia-herbal-tea-can-drink-no-sugar-added-6-x-300ml-13281472`),
  drink('Allswell', 'allswell_chestnut_less', 'Allswell Water Chestnut Sugarcane Less Sugar', ['allswell water chestnut less sugar', 'allswell water chestnut and sugar cane less sugar'], { glass: 250 }, [250, 48, 0, 12, 0, 11.5, 5], `${FAIRPRICE}allswell-bottle-drink-water-chestnut-sugar-cane-less-sugar-1l-13281071`),
  drink('Allswell', 'allswell_chestnut', 'Allswell Water Chestnut Sugarcane', ['allswell water chestnut', 'allswell water chestnut and sugar cane'], { glass: 250 }, [250, 100, 0, 25, 0, 25, 7], `${FAIRPRICE}allswell-bottle-drink-water-chestnut-sugarcane-1l-13281005`),
  drink('Allswell', 'allswell_plum', 'Allswell Plum Drink', ['allswell plum', 'allswell sour plum'], { glass: 250 }, [250, 80, 0, 21.3, 0, 20, 450], `${FAIRPRICE}allswell-bottle-drink-plum-1l-13281006`),
  drink('Marigold', 'marigold_jasmine', 'Marigold Jasmine Green Tea Less Sweet', ['marigold jasmine green tea'], { packet: 250 }, [250, 50, 0, 12.5, 0, 12.3, 15], `${FAIRPRICE}13167716`),

  // Milk and soya, by the 200 ml packet or glass. Milk sugar is not counted in the Nutri-Grade.
  drink('Marigold', 'marigold_hl_plain', 'Marigold HL Milk', ['marigold hl', 'marigold hl low fat milk', 'marigold hl milk plain', 'hl milk'], CARTON, [200, 100, 10, 10.6, 2, undefined, 152], `${FAIRPRICE}bcrs-marigold-hl-bottle-milk-plain-1-89l-13281144`),
  drink('Marigold', 'marigold_hl_chocolate', 'Marigold HL Chocolate Milk', ['hl chocolate milk', 'marigold hl chocolate'], CARTON, [200, 149, 10.4, 22.4, 2, 10.8, 152], `${FAIRPRICE}bcrs-marigold-hl-bottle-milk-chocolate-1-89l-13281218`),
  drink('Marigold', 'marigold_hl_strawberry', 'Marigold HL Strawberry Milk', ['hl strawberry milk', 'marigold hl strawberry'], CARTON, [200, 138, 10, 20, 2, 10.2, 148], `${FAIRPRICE}marigold-hl-milk-strawberry-946ml-11641604`),
  drink('Marigold', 'marigold_hl_banana', 'Marigold HL Banana Milk', ['hl banana milk', 'marigold hl banana'], CARTON, [200, 136, 10, 19.4, 2, 9.2, 152], `${FAIRPRICE}marigold-hl-milk-banana-946ml-10977034`),
  drink('Marigold', 'marigold_uht_chocolate', 'Marigold UHT Chocolate Milk', ['marigold chocolate milk'], CARTON, [100, 63, 2.8, 9.8, 1.4, 5, 53], `${FAIRPRICE}marigold-uht-milk-packet-chocolate-6s-x-200ml-13085416`),
  drink('Marigold', 'marigold_uht_strawberry', 'Marigold UHT Strawberry Milk', ['marigold strawberry milk'], CARTON, [250, 173, 7, 24.8, 5], `${FAIRPRICE}marigold-uht-milk-strawberry-6s-x-200ml-13085417`),
  drink('Marigold', 'marigold_uht_low_fat', 'Marigold UHT Low Fat Milk', ['marigold low fat milk'], CARTON, [250, 118, 9, 12.8, 3.3, undefined, 108], `${FAIRPRICE}marigold-uht-milk-packet-low-fat-6s-x-200ml-13085418`),
  drink('Marigold', 'marigold_fresh', 'Marigold 100% Fresh Milk', ['marigold fresh milk'], CARTON, [200, 134, 7, 10, 7.2, undefined, 70], `${FAIRPRICE}marigold-100-fresh-milk-1lt-11128982`),
  drink('Meiji', 'meiji_fresh', 'Meiji Fresh Milk', ['meiji milk', 'meiji fresh milk regular'], CARTON, [200, 140, 6.6, 10, 8.2, undefined, 89.2], `${FAIRPRICE}meiji-fresh-milk-regular-450ml-12678599`),
  drink('Farmhouse', 'farmhouse_uht_low_fat', 'Farmhouse UHT Low Fat Milk', ['farmhouse low fat uht milk'], CARTON, [100, 46, 3.3, 5, 1.1, 4.6, 44], `${FAIRPRICE}farmhouse-uht-milk---low-fat-12708021`),
  drink('Dutch Lady', 'dutch_lady_full_cream', 'Dutch Lady UHT Full Cream Milk', ['dutch lady full cream milk', 'dutch lady pure farm full cream milk'], CARTON, [100, 64, 2.7, 5.9, 3.3, 5, 40], `${FAIRPRICE}dutch-lady-uht-milk-full-cream-plain-12-x-1l-ctn-12700123`),
  drink('Vitasoy', 'vitasoy_chocolate', 'Vitasoy Chocolate Soya Bean Drink', ['vitasoy chocolate', 'vitasoy chocolate soya milk'], { packet: 250 }, [250, 160, 3.3, 29, 3.3, 22, 130], `${FAIRPRICE}vitasoy-soy-packet-drink-chocolate-6s-x-250ml-12110848`),
  drink('Vitasoy', 'vitasoy_malted', 'Vitasoy Malted Soyabean Milk', ['vitasoy malted soya milk', 'vitasoy malted'], { packet: 250 }, [100, 51, 1.8, 7.4, 1.5, 6], `${FAIRPRICE}vitasoy-malted-soyabean-milk-bundle-of-3-3-x-250ml-90149887`),
  drink('Marigold', 'power_beans_unsweetened', 'Marigold Power Beans Soya Milk Unsweetened', ['power beans unsweetened', 'marigold power beans no sugar'], CARTON, [200, 58, 7, 2.6, 2.2, 1, 46], `${FAIRPRICE}marigold-power-beans-fresh-soya-milk-unsweetened-946ml-13024479`),
  drink('Marigold', 'power_beans_reduced', 'Marigold Power Beans Soya Milk Reduced Sugar', ['power beans reduced sugar', 'marigold power beans'], CARTON, [200, 98, 7, 12.8, 2, 8.8, 38], `${FAIRPRICE}marigold-power-beans-fresh-soya-milk-reduced-sugar-946ml-13024475`),
];

export const SG_DRINK_ITEMS: SgFoodItem[] = PACKAGED_DRINKS.map((entry) => entry.item);

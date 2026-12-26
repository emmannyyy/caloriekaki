/** The day card's templates, in the order people see them. The first is what everyone starts with. */
import { layoutBigNumber } from './bigNumber';
import { layoutClean } from './clean';
import { layoutFilm } from './film';
import type { DayCardInput, DayCardTheme } from './model';
import { layoutPicnic, type PicnicLayout } from './picnic';
import { layoutReceipt } from './receipt';
import type { Scene } from './scene';

export type DayCardTemplate = 'clean' | 'number' | 'receipt' | 'film' | 'picnic';

/** `themes`: comes in light and dark. The others have one look. */
export const DAY_CARD_TEMPLATES: Array<{ id: DayCardTemplate; name: string; themes: boolean }> = [
  { id: 'clean', name: 'Clean', themes: true },
  { id: 'number', name: 'Big number', themes: false },
  { id: 'receipt', name: 'Receipt', themes: false },
  { id: 'film', name: 'Film', themes: false },
  { id: 'picnic', name: 'Picnic', themes: true },
];

const FLAT: Record<Exclude<DayCardTemplate, 'picnic'>, (input: DayCardInput, theme: DayCardTheme) => Scene> = {
  clean: layoutClean,
  number: layoutBigNumber,
  receipt: layoutReceipt,
  film: layoutFilm,
};

/** Ready to be drawn. Picnic has its own drawing; the rest share one. */
export type DayCardDrawing = { template: 'picnic'; layout: PicnicLayout } | { template: Exclude<DayCardTemplate, 'picnic'>; scene: Scene };

export const drawDayCard = (template: DayCardTemplate, input: DayCardInput, theme: DayCardTheme): DayCardDrawing =>
  template === 'picnic' ? { template, layout: layoutPicnic(input) } : { template, scene: FLAT[template](input, theme) };

/** The saved choice, or the first template for people who never chose one. */
export const templateFrom = (saved: unknown) => DAY_CARD_TEMPLATES.find(({ id }) => id === saved) ?? DAY_CARD_TEMPLATES[0];

export * from './model';
export { SHADE_STOPS, type Scene, type Shade, type Word } from './scene';

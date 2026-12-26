import type { DayCardDrawing, DayCardTheme } from '../../services/dayCard';
import type { KakiOutfit, KakiStage } from '../kaki';
import { FlatCard } from './FlatCard';
import { PicnicCard } from './PicnicCard';

export interface CardPhotos {
  /** Photo of each meal, by meal id. */
  photos: Readonly<Record<string, string | undefined>>;
  /** Every photo on the card is drawn. */
  onReady?: () => void;
  /** Its file is gone or broken. */
  onPhotoFailed?: (id: string) => void;
}

export interface DayCardProps extends CardPhotos {
  drawing: DayCardDrawing;
  theme: DayCardTheme;
  /** Points per picture pixel. `1 / PixelRatio.get()` draws it at its real size. */
  k: number;
  /** Kaki, who is only on Picnic. */
  look: { stage: KakiStage; outfit: KakiOutfit | undefined };
}

/** The shared picture of a day, in whichever template it was laid out. */
export function DayCard({ drawing, theme, look, ...rest }: DayCardProps) {
  return drawing.template === 'picnic' ? <PicnicCard layout={drawing.layout} theme={theme} look={look} {...rest} /> : <FlatCard scene={drawing.scene} {...rest} />;
}

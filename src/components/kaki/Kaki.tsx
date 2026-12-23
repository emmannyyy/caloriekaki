import { KakiMascot } from '../KakiMascot';
import type { KakiProps } from './types';

/** Placeholder until the drawn Kaki lands; same props. */
export function Kaki({ size, face }: KakiProps) {
  return <KakiMascot size={size} face={face} />;
}

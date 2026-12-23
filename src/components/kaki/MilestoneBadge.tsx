import { memo, useId, useMemo } from 'react';
import { buildBadge, type MilestoneDays } from './badge';
import { Figure } from './Figure';

export interface MilestoneBadgeProps {
  days: MilestoneDays;
  size: number;
  /** Not earned yet: a pale outline with the number still readable. */
  locked?: boolean;
}

export const MilestoneBadge = memo(function MilestoneBadge({ days, size, locked = false }: MilestoneBadgeProps) {
  const id = `badge${useId().replace(/\W/g, '')}`;
  const scene = useMemo(() => buildBadge(days, locked), [days, locked]);
  return <Figure scene={scene} size={size} id={id} animated={false} />;
});

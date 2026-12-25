import { memo, useId } from 'react';
import type { NonStreakBadgeId } from '../../features/journey/badges';
import { buildAchievementBadge } from './achievementBadge';
import { Figure } from './Figure';

export interface AchievementBadgeProps {
  badgeId: NonStreakBadgeId;
  size: number;
  locked?: boolean;
}

export const AchievementBadge = memo(function AchievementBadge({ badgeId, size, locked = false }: AchievementBadgeProps) {
  const id = `ab${useId().replace(/\W/g, '')}`;
  return <Figure scene={buildAchievementBadge(badgeId, locked)} size={size} id={id} animated={false} />;
});

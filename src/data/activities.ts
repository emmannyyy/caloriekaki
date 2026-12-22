/** Everyday sports for "Other" workouts. MET values are approximate, for moderate effort. */
export interface ActivityDefinition {
  name: string;
  met: number;
  /** Words people type or say for it. */
  aliases?: string[];
}

export const ACTIVITIES: readonly ActivityDefinition[] = [
  { name: 'Walk', met: 3.5, aliases: ['walking', 'brisk walk'] },
  { name: 'Cycling', met: 7, aliases: ['cycle', 'bike', 'biking', 'spin'] },
  { name: 'Swimming', met: 6, aliases: ['swim', 'laps'] },
  { name: 'Badminton', met: 5.5 },
  { name: 'Football', met: 7, aliases: ['soccer', 'futsal'] },
  { name: 'Basketball', met: 6.5 },
  { name: 'Tennis', met: 6.8 },
  { name: 'Pickleball', met: 5 },
  { name: 'Hiking', met: 6, aliases: ['hike', 'trek'] },
  { name: 'Yoga', met: 2.5 },
  { name: 'Pilates', met: 2.8 },
  { name: 'HIIT', met: 7.5, aliases: ['circuit', 'bootcamp'] },
  { name: 'Climbing', met: 6, aliases: ['bouldering', 'climb'] },
  { name: 'Dance', met: 5.5, aliases: ['zumba', 'kpop'] },
  { name: 'Boxing', met: 7, aliases: ['muay thai', 'kickboxing'] },
  { name: 'Rowing', met: 6, aliases: ['erg', 'dragon boat'] },
  { name: 'Elliptical', met: 5 },
  { name: 'Stairs', met: 7, aliases: ['stair', 'stairmaster'] },
];

export function findActivity(text: string): ActivityDefinition | undefined {
  const wanted = text.trim().toLowerCase();
  if (!wanted) return undefined;
  return ACTIVITIES.find((item) => [item.name.toLowerCase(), ...(item.aliases ?? [])].includes(wanted));
}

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
  { name: 'Rowing', met: 6, aliases: ['erg'] },
  { name: 'Elliptical', met: 5 },
  { name: 'Stairs', met: 7, aliases: ['stair', 'stairmaster'] },
  { name: 'Netball', met: 6.5 },
  { name: 'Volleyball', met: 4, aliases: ['beach volleyball'] },
  { name: 'Table tennis', met: 4, aliases: ['ping pong', 'pingpong'] },
  { name: 'Squash', met: 7.3 },
  { name: 'Padel', met: 6 },
  { name: 'Barre', met: 4 },
  { name: 'Martial arts', met: 7, aliases: ['taekwondo', 'karate', 'judo', 'bjj', 'jiu jitsu', 'silat', 'mma'] },
  { name: 'Dragon boat', met: 7, aliases: ['dragonboat', 'dragon boating'] },
  { name: 'Kayaking', met: 5, aliases: ['kayak', 'canoeing', 'paddling', 'sup'] },
  { name: 'Frisbee', met: 6, aliases: ['ultimate', 'ultimate frisbee'] },
  { name: 'Touch rugby', met: 6.3, aliases: ['rugby', 'touch'] },
  { name: 'Floorball', met: 7, aliases: ['hockey'] },
  { name: 'Skating', met: 7, aliases: ['inline skating', 'rollerblading', 'ice skating', 'roller skating'] },
  { name: 'Jump rope', met: 8.8, aliases: ['skipping', 'skip rope'] },
  { name: 'Golf', met: 4.8 },
  { name: 'Tai chi', met: 3, aliases: ['taichi', 'qigong'] },
];

/** Offered first when making a plan. The rest are one tap away. */
export const POPULAR_SPORTS: readonly string[] = [
  'Badminton', 'Tennis', 'Pickleball', 'Pilates', 'Yoga', 'Swimming', 'Cycling', 'Football', 'Basketball', 'Dance', 'Climbing', 'Hiking',
];

/** Popular ones and any already chosen first, then everything else when asked for. */
export function sportsToOffer(chosen: readonly string[], showAll: boolean): string[] {
  const first = [...POPULAR_SPORTS, ...chosen.filter((name) => !POPULAR_SPORTS.includes(name))];
  return showAll ? [...first, ...ACTIVITIES.map((item) => item.name).filter((name) => !first.includes(name))] : first;
}

export function findActivity(text: string): ActivityDefinition | undefined {
  const wanted = text.trim().toLowerCase();
  if (!wanted) return undefined;
  return ACTIVITIES.find((item) => [item.name.toLowerCase(), ...(item.aliases ?? [])].includes(wanted));
}

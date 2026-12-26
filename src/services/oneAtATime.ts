/** Photo work that hangs must not hold up every photo after it. */
const GIVE_UP_MS = 15_000;

let last: Promise<unknown> = Promise.resolve();

function withinTime<T>(work: Promise<T>): Promise<T> {
  return new Promise((ok, no) => {
    const timer = setTimeout(() => no(new Error('Photo took too long')), GIVE_UP_MS);
    work.then(ok, no).finally(() => clearTimeout(timer));
  });
}

/**
 * Runs heavy photo work one piece after another, with a pause in between so
 * taps and scrolling get their turn.
 */
export function oneAtATime<T>(work: () => Promise<T>): Promise<T> {
  const mine = last.then(() => withinTime(work()));
  const pause = () => new Promise((next) => setTimeout(next, 0));
  last = mine.then(pause, pause);
  return mine;
}

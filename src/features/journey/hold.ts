/**
 * Keeps celebrations waiting while something else has the screen. Any screen
 * with an open modal calls `useHoldCelebrations(open)`.
 */
import { useEffect, useSyncExternalStore } from 'react';

const holders = new Set<object>();
const listeners = new Set<() => void>();
const changed = () => listeners.forEach((listener) => listener());

export function holdCelebrations(): () => void {
  const holder = {};
  holders.add(holder);
  changed();
  return () => {
    if (holders.delete(holder)) changed();
  };
}

/** How many screens have a modal open right now. */
export const openModals = (): number => holders.size;

export const celebrationsHeld = (): boolean => holders.size > 0;

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function useHoldCelebrations(active: boolean): void {
  useEffect(() => (active ? holdCelebrations() : undefined), [active]);
}

export const useCelebrationsHeld = (): boolean => useSyncExternalStore(subscribe, celebrationsHeld, celebrationsHeld);

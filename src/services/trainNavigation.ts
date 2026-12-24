import { useSyncExternalStore } from 'react';

export type TrainNavRequest =
  | { seq: number; kind: 'start_run'; resume?: boolean }
  | { seq: number; kind: 'past_run' }
  | { seq: number; kind: 'gym' }
  | { seq: number; kind: 'repeat_gym'; title: string; exerciseIds: string[] };

let seq = 0;
let pending: TrainNavRequest | null = null;
const listeners = new Set<() => void>();

function emit(): void {
  listeners.forEach((listener) => listener());
}

const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
};

type NewRequest =
  | { kind: 'start_run'; resume?: boolean }
  | { kind: 'past_run' }
  | { kind: 'gym' }
  | { kind: 'repeat_gym'; title: string; exerciseIds: string[] };

export const trainNav = {
  request(next: NewRequest): void {
    seq += 1;
    pending = { ...next, seq } as TrainNavRequest;
    emit();
  },
  clear(): void {
    if (!pending) return;
    pending = null;
    emit();
  },
  peek(): TrainNavRequest | null {
    return pending;
  },
};

export function useTrainNavRequest(): TrainNavRequest | null {
  return useSyncExternalStore(subscribe, () => pending, () => pending);
}

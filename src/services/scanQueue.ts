import type { MealDraft, MealType } from '../types';

/** `asking` holds several photos until the person says whether they are one meal. */
export type ScanJobStatus = 'asking' | 'waiting' | 'working' | 'ready' | 'failed';

export interface ScanJobProblem {
  title: string;
  message: string;
  /** Trial must be started before photos can be read. */
  needsTrial?: boolean;
  /** Offer a paid plan, when one is on sale. */
  upgrade?: boolean;
  /** Nobody has to do anything: try again next time the app is opened. */
  retryOnOpen?: boolean;
}

/** One meal being counted in the background. */
export interface ScanJob {
  id: string;
  /** Sent with every try, so retries still count as one scan. */
  scanId: string;
  photoUris: string[];
  text?: string;
  /** When and where the meal belongs, fixed when it was snapped. */
  createdAt: string;
  dateKey: string;
  mealType: MealType;
  status: ScanJobStatus;
  tries: number;
  draft?: MealDraft;
  problem?: ScanJobProblem;
  /** Its photos are still being copied somewhere safe. Counting starts after that. */
  saving?: boolean;
  /** Too many photos were picked for one meal, so each became its own. */
  splitUp?: boolean;
}

export type NewScanJob = Pick<ScanJob, 'photoUris' | 'text' | 'dateKey' | 'mealType' | 'saving' | 'splitUp'> & {
  scanId?: string;
  /** Ask whether the photos are one meal before counting. */
  ask?: boolean;
  /** When the scan began, if that was before now. */
  createdAt?: string;
};

/** What to do after a failed try. */
export interface ScanFailure {
  problem: ScanJobProblem;
  /** Milliseconds before trying again without being asked. Null stops here. */
  retryInMs: number | null;
}

export interface ScanQueueDeps {
  run: (job: ScanJob) => Promise<MealDraft>;
  explain: (error: unknown, job: ScanJob) => ScanFailure;
  save: (jobs: ScanJob[]) => void;
  now?: () => number;
  wait?: (ms: number, then: () => void) => void;
}

export const MAX_AT_ONCE = 2;
export const MAX_AUTO_TRIES = 3;

const randomId = () => Math.random().toString(36).slice(2, 10);
export const newScanId = (now = Date.now()) => `scan_${now.toString(36)}_${randomId()}`;

/**
 * Counts meals in the background, two at a time, while the person carries on.
 * Jobs are saved after every change, so closing the app loses nothing.
 */
export class ScanQueue {
  private jobs: ScanJob[] = [];
  private listeners = new Set<() => void>();
  private pausedUntil = 0;

  constructor(private deps: ScanQueueDeps) {}

  /** Swap in fresh callbacks (current session, plan) without losing the queue. */
  setDeps(deps: ScanQueueDeps): void {
    this.deps = deps;
  }

  getJobs = (): ScanJob[] => this.jobs;

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };

  /** Brings back saved jobs. Anything cut off mid-scan starts again. */
  restore(saved: ScanJob[]): void {
    const known = new Set(this.jobs.map((job) => job.id));
    const back = saved
      .filter((job) => !known.has(job.id))
      .map((job) => (job.status === 'working' ? { ...job, status: 'waiting' as const } : job));
    this.commit([...back, ...this.jobs]);
    this.pump();
  }

  /** `running` hands over a scan already in progress instead of starting it again. */
  add(input: NewScanJob, running?: Promise<MealDraft>): ScanJob {
    const job = this.newJob(input, running !== undefined);
    this.commit([...this.jobs, job]);
    if (running) void this.settle(job.id, running);
    else this.pump();
    return job;
  }

  addMany(inputs: NewScanJob[]): ScanJob[] {
    const added = inputs.map((input) => this.newJob(input));
    this.commit([...this.jobs, ...added]);
    this.pump();
    return added;
  }

  /** Several photos are one meal, or a meal each. */
  answer(id: string, answer: 'one' | 'separate'): void {
    const job = this.jobs.find((entry) => entry.id === id);
    if (job?.status !== 'asking') return;
    const meals =
      answer === 'one'
        ? [{ ...job, status: 'waiting' as const }]
        : job.photoUris.map((uri) =>
            this.newJob({
              photoUris: [uri],
              dateKey: job.dateKey,
              mealType: job.mealType,
              createdAt: job.createdAt,
              saving: job.saving,
            }),
          );
    this.commit(this.jobs.flatMap((entry) => (entry.id === id ? meals : [entry])));
    this.pump();
  }

  /** Points at the kept copy of a photo. False when no meal has that photo any more. */
  replacePhoto(from: string, to: string): boolean {
    if (!this.jobs.some((job) => job.photoUris.includes(from))) return false;
    this.commit(
      this.jobs.map((job) =>
        job.photoUris.includes(from) ? { ...job, photoUris: job.photoUris.map((uri) => (uri === from ? to : uri)) } : job,
      ),
    );
    return true;
  }

  photosSaved(id: string): void {
    this.patch(id, { saving: undefined });
    this.pump();
  }

  /** Changes made while checking a meal. */
  update(id: string, change: Pick<ScanJob, 'photoUris' | 'draft' | 'saving'>): void {
    this.patch(id, change);
  }

  retry(id: string): void {
    this.pausedUntil = 0;
    this.patch(id, { status: 'waiting', tries: 0, problem: undefined });
    this.pump();
  }

  remove(id: string): void {
    this.commit(this.jobs.filter((job) => job.id !== id));
    this.pump();
  }

  /** Undoes a removal: back where it was. A scan that was cut off starts again. */
  putBack(job: ScanJob, index: number): void {
    if (this.jobs.some((entry) => entry.id === job.id)) return;
    const next = [...this.jobs];
    next.splice(index, 0, job.status === 'working' ? { ...job, status: 'waiting' } : job);
    this.commit(next);
    this.pump();
  }

  clear(): void {
    this.commit([]);
  }

  /** Call when the app opens or comes back: picks up anything that was cut off. */
  wake(): void {
    this.pausedUntil = 0;
    if (this.jobs.some((job) => job.status === 'failed' && job.problem?.retryOnOpen)) {
      this.commit(
        this.jobs.map((job) =>
          job.status === 'failed' && job.problem?.retryOnOpen
            ? { ...job, status: 'waiting' as const, tries: 0, problem: undefined }
            : job,
        ),
      );
    }
    this.pump();
  }

  private newJob(input: NewScanJob, running = false): ScanJob {
    const now = this.now();
    return {
      id: `job_${now.toString(36)}_${randomId()}`,
      scanId: input.scanId ?? newScanId(now),
      photoUris: input.photoUris,
      text: input.text,
      createdAt: input.createdAt ?? new Date(now).toISOString(),
      dateKey: input.dateKey,
      mealType: input.mealType,
      status: input.ask ? 'asking' : running ? 'working' : 'waiting',
      tries: running ? 1 : 0,
      ...(input.saving ? { saving: true } : {}),
      ...(input.splitUp ? { splitUp: true } : {}),
    };
  }

  private now(): number {
    return (this.deps.now ?? Date.now)();
  }

  private commit(next: ScanJob[]): void {
    this.jobs = next;
    this.deps.save(next);
    for (const listener of this.listeners) listener();
  }

  private patch(id: string, change: Partial<ScanJob>): void {
    if (!this.jobs.some((job) => job.id === id)) return;
    this.commit(this.jobs.map((job) => (job.id === id ? { ...job, ...change } : job)));
  }

  private resume(): void {
    // Timers can fire a touch early. A later pause still wins.
    if (this.pausedUntil - this.now() > 100) return;
    this.pausedUntil = 0;
    this.pump();
  }

  private pump(): void {
    if (this.now() < this.pausedUntil) return;
    while (this.jobs.filter((job) => job.status === 'working').length < MAX_AT_ONCE) {
      const next = this.jobs.find((job) => job.status === 'waiting' && !job.saving);
      if (!next) return;
      this.patch(next.id, { status: 'working', tries: next.tries + 1 });
      const job = this.jobs.find((entry) => entry.id === next.id)!;
      void this.settle(job.id, this.deps.run(job));
    }
  }

  private async settle(id: string, running: Promise<MealDraft>): Promise<void> {
    try {
      const draft = await running;
      this.patch(id, { status: 'ready', draft, problem: undefined });
    } catch (error) {
      const job = this.jobs.find((entry) => entry.id === id);
      if (!job) return;
      const { problem, retryInMs } = this.deps.explain(error, job);
      if (retryInMs !== null && job.tries < MAX_AUTO_TRIES) {
        this.patch(id, { status: 'waiting' });
        // One slow-down applies to everything waiting, so a limit isn't hit repeatedly.
        this.pausedUntil = Math.max(this.pausedUntil, this.now() + retryInMs);
        (this.deps.wait ?? ((ms, then) => void setTimeout(then, ms)))(retryInMs, () => this.resume());
        return;
      }
      this.patch(id, { status: 'failed', problem });
    }
    this.pump();
  }
}

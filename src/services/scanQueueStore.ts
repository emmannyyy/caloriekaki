import { resolveMealPhoto } from './mealPhotos';
import { PhotoPicks } from './photoPicks';
import { ScanQueue, type ScanJob } from './scanQueue';

const FILE = 'pending-scans.json';

export interface SavedScans {
  jobs: ScanJob[];
  /** Camera stays open after each photo. */
  keepSnapping: boolean;
}

let keepSnapping = false;
/** Nothing is written until the saved jobs have been read, so opening the app can't erase them. */
let loaded = false;

const save = (jobs: ScanJob[]) => {
  if (loaded) void saveScans({ jobs, keepSnapping });
};

/** The one queue. `ScanQueueProvider` gives it a way to reach the AI. */
export const scanQueue = new ScanQueue({
  run: () => Promise.reject(new Error('Scans are not ready yet')),
  explain: () => ({ problem: { title: '', message: '', retryOnOpen: true }, retryInMs: 1_000 }),
  save,
});
export const saveQueuedJobs = save;

/** Album photos on their way. `ScanQueueProvider` connects it to the album and the queue. */
export const photoPicks = new PhotoPicks({ open: () => Promise.resolve(null), deliver: () => {} });

export async function openScanQueue(): Promise<boolean> {
  if (!loaded) {
    const saved = await loadSavedScans();
    keepSnapping = saved.keepSnapping;
    loaded = true;
    scanQueue.restore(saved.jobs);
  }
  return keepSnapping;
}

export function rememberKeepSnapping(next: boolean): void {
  keepSnapping = next;
  save(scanQueue.getJobs());
}

let writing: Promise<void> = Promise.resolve();

async function fileUri() {
  const fs = await import('expo-file-system/legacy');
  return fs.documentDirectory ? { fs, uri: fs.documentDirectory + FILE } : null;
}

export async function loadSavedScans(): Promise<SavedScans> {
  const empty: SavedScans = { jobs: [], keepSnapping: false };
  try {
    const at = await fileUri();
    if (!at || !(await at.fs.getInfoAsync(at.uri)).exists) return empty;
    const saved = JSON.parse(await at.fs.readAsStringAsync(at.uri)) as Partial<SavedScans>;
    return {
      keepSnapping: saved.keepSnapping === true,
      jobs: (Array.isArray(saved.jobs) ? saved.jobs : []).map((job) => ({
        ...job,
        // The app's folder moves on every update.
        photoUris: job.photoUris.map((uri) => resolveMealPhoto(uri) ?? uri),
      })),
    };
  } catch {
    return empty;
  }
}

export function saveScans(state: SavedScans): Promise<void> {
  const contents = JSON.stringify(state);
  writing = writing.then(async () => {
    try {
      const at = await fileUri();
      if (at) await at.fs.writeAsStringAsync(at.uri, contents);
    } catch {
      // The queue still works until the app closes.
    }
  });
  return writing;
}

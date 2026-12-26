import type { ScanQueue } from './scanQueue';

/**
 * Swaps each queued photo for a small copy of our own, one at a time. Camera
 * and album files can vanish, and are far too big for a list.
 */
export function createPhotoSaver({
  queue,
  keep,
  drop,
}: {
  queue: Pick<ScanQueue, 'getJobs' | 'replacePhoto' | 'photosSaved'>;
  keep: (uri: string, name: string) => Promise<string | undefined>;
  drop: (uri: string) => Promise<void>;
}): () => void {
  let busy = false;
  const work = async () => {
    for (let job = queue.getJobs().find((entry) => entry.saving); job; job = queue.getJobs().find((entry) => entry.saving)) {
      for (const [index, uri] of job.photoUris.entries()) {
        const kept = await keep(uri, `${job.id}_${index}`).catch(() => uri);
        // The meal may have been split or deleted meanwhile, so go by the photo.
        if (kept && kept !== uri && !queue.replacePhoto(uri, kept)) await drop(kept).catch(() => undefined);
      }
      queue.photosSaved(job.id);
    }
  };
  return () => {
    if (busy) return;
    busy = true;
    void work().finally(() => (busy = false));
  };
}

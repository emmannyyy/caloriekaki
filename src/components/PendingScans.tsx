import React from 'react';
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from 'react-native';
import { MAX_MEAL_PHOTOS, type PhotoPick } from '../services/photoPicks';
import type { ScanJob } from '../services/scanQueue';
import { colors, radii, spacing, tabularNums } from '../theme/tokens';
import { PlusIcon, TrashIcon, TypeIcon, XIcon } from './AppIcons';
import { PhotosOnTheWay, PhotoThumb, SameMeal } from './PhotoTray';

/** Meals being counted, and finished ones waiting for a quick check. */
export function PendingScans({
  jobs,
  picks,
  dayOf,
  onSameMeal,
  onPickAgain,
  onRemovePick,
  onReview,
  onAdd,
  onAddAll,
  onRetry,
  onRemove,
  onDiscard,
  onStartTrial,
  onUpgrade,
}: {
  jobs: ScanJob[];
  /** Album photos that haven't arrived yet. */
  picks: PhotoPick[];
  /** Names the day a meal goes to, when that isn't today. */
  dayOf: (job: ScanJob) => string | null;
  onSameMeal: (job: ScanJob, answer: 'one' | 'separate') => void;
  onPickAgain: (id: string) => void;
  onRemovePick: (id: string) => void;
  onReview: (job: ScanJob) => void;
  onAdd: (job: ScanJob) => void;
  onAddAll: (jobs: ScanJob[]) => void;
  onRetry: (jobs: ScanJob[]) => void;
  onRemove: (jobs: ScanJob[]) => void;
  /** Can be undone, so it doesn't ask first. */
  onDiscard: (job: ScanJob) => void;
  onStartTrial: () => void;
  onUpgrade?: () => void;
}) {
  const coming = picks.filter((pick) => pick.state !== 'opening');
  if (jobs.length === 0 && coming.length === 0) return null;
  const asking = jobs.filter((job) => job.status === 'asking');
  const ready = jobs.filter((job) => job.status === 'ready' && job.draft);
  const counting = jobs.filter((job) => job.status === 'waiting' || job.status === 'working');
  // Ten photos hitting the same limit is one problem, not ten.
  const stuck = new Map<string, ScanJob[]>();
  for (const job of jobs) {
    if (job.status !== 'failed' || !job.problem) continue;
    stuck.set(job.problem.title, [...(stuck.get(job.problem.title) ?? []), job]);
  }
  const title =
    ready.length > 0
      ? `${ready.length} to check`
      : counting.length > 0
        ? `Counting ${counting.length}`
        : asking.length > 0
          ? 'One quick question'
          : coming.some((pick) => pick.state !== 'failed')
            ? 'Adding your photos'
            : 'Not counted yet';
  /** A meal for another day says so, or it would seem to vanish when added. */
  const withDay = (job: ScanJob, words: string) => {
    const day = dayOf(job);
    return day ? `${words} · ${day}` : words;
  };

  return (
    <View style={styles.wrap} testID="counting-card">
      <View style={styles.head}>
        <Text style={styles.title} accessibilityLiveRegion="polite">
          {title}
          {ready.length > 0 && counting.length > 0 ? (
            <Text style={styles.sub}>{`  ${counting.length} still counting`}</Text>
          ) : null}
        </Text>
        {ready.length > 1 ? (
          <Pressable onPress={() => onAddAll(ready)} hitSlop={12} accessibilityRole="button" testID="counting-add-all">
            <Text style={styles.link}>Add all {ready.length}</Text>
          </Pressable>
        ) : null}
      </View>

      <View style={styles.list}>
        {counting.some((job) => job.splitUp) ? (
          <Text style={styles.meta} testID="counting-split-note">
            More than {MAX_MEAL_PHOTOS} photos, so each one is its own meal.
          </Text>
        ) : null}

        {asking.map((job) => (
          <SameMeal
            key={job.id}
            photoUris={job.photoUris}
            onOne={() => onSameMeal(job, 'one')}
            onSeparate={() => onSameMeal(job, 'separate')}
            onRemove={() => onDiscard(job)}
          />
        ))}

        {coming.map((pick) => (
          <PhotosOnTheWay key={pick.id} pick={pick} onAgain={onPickAgain} onRemove={onRemovePick} />
        ))}

        {ready.map((job) => (
          <View key={job.id} style={styles.row} testID="counting-row-ready">
            <Pressable
              onPress={() => onReview(job)}
              testID="counting-check"
              style={({ pressed }) => [styles.main, pressed && styles.pressed]}
              accessibilityRole="button"
              accessibilityLabel={`Check ${job.draft!.title}, about ${Math.round(job.draft!.totalCalories)} kcal`}
            >
              <Thumb job={job} />
              <View style={styles.copy}>
                <Text style={styles.name} numberOfLines={3}>{job.draft!.title}</Text>
                <Text style={styles.meta}>
                  {withDay(job, `About ${Math.round(job.draft!.totalCalories).toLocaleString('en-SG')} kcal`)}
                </Text>
              </View>
            </Pressable>
            <View style={styles.actions}>
              <Pressable
                onPress={() => onDiscard(job)}
                style={({ pressed }) => [styles.remove, pressed && styles.pressed]}
                accessibilityRole="button"
                accessibilityLabel={`Delete ${job.draft!.title}`}
                testID="counting-delete"
              >
                <TrashIcon size={20} color={colors.inkSecondary} />
              </Pressable>
              <Pressable
                onPress={() => onAdd(job)}
                style={({ pressed }) => [styles.add, pressed && styles.pressed]}
                accessibilityRole="button"
                accessibilityLabel={`Add ${job.draft!.title} without checking`}
                testID="counting-add"
              >
                <PlusIcon size={16} color={colors.inkInverse} strokeWidth={2.6} />
                <Text style={styles.addText}>Add</Text>
              </Pressable>
            </View>
          </View>
        ))}

        {counting.map((job) => (
          <View key={job.id} style={styles.row} testID="counting-row-waiting">
            <View style={styles.main} accessible accessibilityLabel={job.text ? `Counting ${job.text}` : 'Counting your meal'}>
              <Thumb job={job} faded />
              <View style={styles.copy}>
                <Text style={styles.name} numberOfLines={1}>{job.text || 'Counting your meal'}</Text>
                <Text style={styles.meta}>{withDay(job, job.status === 'waiting' ? 'Up next' : 'Usually a few seconds')}</Text>
              </View>
            </View>
            <View style={styles.actions}>
              <Pressable
                onPress={() => onDiscard(job)}
                style={({ pressed }) => [styles.remove, pressed && styles.pressed]}
                accessibilityRole="button"
                accessibilityLabel={job.text ? `Delete ${job.text}` : 'Delete this photo'}
                testID="counting-delete"
              >
                <TrashIcon size={20} color={colors.inkSecondary} />
              </Pressable>
              {job.status === 'working' ? <ActivityIndicator size="small" color={colors.primary} style={styles.spinner} /> : null}
            </View>
          </View>
        ))}

        {[...stuck.values()].map((group) => {
          const problem = group[0].problem!;
          const seePlans = problem.upgrade && onUpgrade;
          return (
            <View key={problem.title} style={styles.problem} testID="counting-problem">
              <View style={styles.problemHead}>
                <View style={styles.thumbs}>
                  {group.slice(0, 5).map((job) => (
                    <Thumb key={job.id} job={job} faded small />
                  ))}
                  {group.length > 5 ? <Text style={styles.meta}>+{group.length - 5}</Text> : null}
                </View>
                <Pressable
                  onPress={() => onRemove(group)}
                  hitSlop={6}
                  style={({ pressed }) => [styles.remove, pressed && styles.pressed]}
                  accessibilityRole="button"
                  accessibilityLabel={group.length === 1 ? 'Remove this photo' : `Remove these ${group.length} photos`}
                  testID="counting-problem-remove"
                >
                  <XIcon size={16} color={colors.inkSecondary} />
                </Pressable>
              </View>
              <Text style={styles.name}>{problem.title}</Text>
              <Text style={styles.meta}>{problem.message}</Text>
              <Pressable
                onPress={() => (problem.needsTrial ? onStartTrial() : seePlans ? seePlans() : onRetry(group))}
                style={({ pressed }) => [styles.smallBtn, pressed && styles.pressed]}
                accessibilityRole="button"
                testID="counting-problem-action"
              >
                <Text style={styles.smallBtnText}>
                  {problem.needsTrial ? 'Start free' : seePlans ? 'See Pro plans' : 'Try again'}
                </Text>
              </Pressable>
            </View>
          );
        })}
      </View>
    </View>
  );
}

function Thumb({ job, faded = false, small = false }: { job: ScanJob; faded?: boolean; small?: boolean }) {
  const size = small ? styles.photoSmall : styles.photo;
  return job.photoUris[0] ? (
    <PhotoThumb uri={job.photoUris[0]} style={[size, faded && styles.photoWaiting]} />
  ) : (
    <View style={[size, styles.noPhoto]}>
      <TypeIcon size={small ? 16 : 20} color={colors.inkSecondary} />
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { gap: spacing.sm },
  head: { flexDirection: 'row', alignItems: 'baseline', justifyContent: 'space-between', gap: spacing.md },
  title: { flexShrink: 1, fontSize: 18, lineHeight: 23, fontWeight: '700', letterSpacing: -0.3, color: colors.ink, ...tabularNums },
  sub: { fontSize: 14, fontWeight: '500', letterSpacing: 0, color: colors.inkSecondary },
  link: { fontSize: 15, fontWeight: '700', color: colors.primaryDark },
  list: {
    borderRadius: radii.xl,
    borderWidth: 1,
    borderColor: colors.primaryBorder,
    backgroundColor: colors.surface,
    padding: spacing.md,
    gap: spacing.lg,
  },
  row: { flexDirection: 'row', alignItems: 'center', gap: spacing.md },
  actions: { flexDirection: 'row', alignItems: 'center', gap: 2, marginLeft: -spacing.sm },
  problem: { gap: spacing.xs },
  problemHead: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  thumbs: { flexDirection: 'row', alignItems: 'center', gap: spacing.xs },
  photoSmall: { width: 40, height: 40, borderRadius: radii.sm, backgroundColor: colors.surfaceSubtle },
  main: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: spacing.md },
  photo: { width: 56, height: 56, borderRadius: radii.md, backgroundColor: colors.surfaceSubtle },
  photoWaiting: { opacity: 0.6 },
  noPhoto: { alignItems: 'center', justifyContent: 'center' },
  copy: { flex: 1, gap: 2 },
  name: { fontSize: 15.5, lineHeight: 20, fontWeight: '700', color: colors.ink },
  meta: { fontSize: 13.5, lineHeight: 18, color: colors.inkSecondary, ...tabularNums },
  smallBtn: {
    alignSelf: 'flex-start',
    marginTop: spacing.xs,
    minHeight: 44,
    paddingHorizontal: 14,
    borderRadius: radii.pill,
    backgroundColor: colors.primarySoft,
    justifyContent: 'center',
  },
  smallBtnText: { fontSize: 14, fontWeight: '700', color: colors.primaryDark },
  add: {
    minHeight: 44,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 14,
    borderRadius: radii.pill,
    backgroundColor: colors.primary,
  },
  addText: { fontSize: 14.5, fontWeight: '700', color: colors.inkInverse },
  remove: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
  spinner: { width: 32 },
  pressed: { opacity: 0.7 },
});

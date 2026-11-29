import Ionicons from '@expo/vector-icons/Ionicons';
import { intervalAt, intervalTotalSec } from '@mvp/domain';
import { useRouter } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { AppState, Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Svg, { Circle } from 'react-native-svg';

import { EntranceView } from '@/components/entrance';
import { ScreenGlow } from '@/components/gradients';
import { Button } from '@/components/button';
import { EmptyState } from '@/components/empty-state';
import { ThemedText } from '@/components/themed-text';
import { ConfirmButton, Panel, ProgressTrack } from '@/components/ui';
import { MaxContentWidth, Radius, Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import { beep, haptic } from '@/lib/feedback';
import { formatDuration } from '@/lib/format';
import {
  elapsedMs,
  phaseProgress,
  phaseTitle,
  useIntervalTimer,
} from '@/lib/interval-timer';
import { useScreenAwake } from '@/lib/keep-awake';
import { usePreferences } from '@/lib/preferences';

const clock = (seconds: number) =>
  `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;

/** The seconds of a phase counted down with a tap each, before the beep of the next one. */
const COUNTDOWN_SEC = 3;
const RING_RADIUS = 45;
const RING_LENGTH = 2 * Math.PI * RING_RADIUS;

export default function IntervalRunScreen() {
  const theme = useTheme();
  return (
    <EntranceView screen style={[styles.fill, { backgroundColor: theme.background }]}>
      <ScreenGlow />
      <IntervalRun />
    </EntranceView>
  );
}

function IntervalRun() {
  const { t } = useTranslation();
  const theme = useTheme();
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { run, start, restart, pause, resume, jumpToPhase, stop, refreshAlerts } = useIntervalTimer();
  const feedback = usePreferences((state) => state.intervalFeedback);
  const setPreferences = usePreferences((state) => state.set);
  const [now, setNow] = useState(() => Date.now());
  const shown = useRef<{ index: number; second: number } | null>(null);
  useScreenAwake();

  const paused = run?.pausedAt != null;
  const position = run ? intervalAt(run.phases, elapsedMs(run, now) / 1000) : null;
  const complete = run !== null && position === null;
  useEffect(() => {
    if (!run || paused || complete) return;
    const tick = setInterval(() => setNow(Date.now()), 200);
    return () => clearInterval(tick);
  }, [run, paused, complete]);

  // Back from the background: the screen catches up by itself, the notifications are topped up.
  useEffect(() => {
    const subscription = AppState.addEventListener('change', (state) => {
      if (state === 'active') {
        setNow(Date.now());
        refreshAlerts();
      }
    });
    return () => subscription.remove();
  }, [refreshAlerts]);

  const index = position?.index ?? -1;
  const second = position ? Math.ceil(position.left_sec) : 0;

  // Sound and vibration on every change of phase, a tap on each of the last seconds.
  useEffect(() => {
    if (!run) return;
    const before = shown.current;
    shown.current = { index, second };
    if (!before) return;
    if (before.index !== index) {
      if (feedback.sound) beep();
      if (feedback.vibration) haptic('alarm');
    } else if (feedback.vibration && second < before.second && second <= COUNTDOWN_SEC && second > 0) {
      haptic('tap');
    }
  }, [run, index, second, feedback.sound, feedback.vibration]);

  if (!run) {
    return <EmptyState title={t('interval.title')} text={t('interval.mineEmpty')} />;
  }

  const close = () => {
    stop();
    router.back();
  };

  if (!position) {
    return (
      <View style={[styles.screen, styles.done, {
        paddingLeft: insets.left + Spacing.three,
        paddingRight: insets.right + Spacing.three,
        paddingBottom: insets.bottom + Spacing.three,
      }]}>
        <ThemedText type="heading" style={styles.doneTitle}>{t('interval.doneTitle')}</ThemedText>
        <ThemedText themeColor="textSecondary">{t('interval.doneText')}</ThemedText>
        <ThemedText themeColor="textSecondary">
          {run.title}, {formatDuration(t, intervalTotalSec(run.phases))}
        </ThemedText>
        <View style={styles.doneActions}>
          <Button title={t('interval.close')} onPress={close} />
          <Button
            variant="secondary"
            title={t('interval.again')}
            onPress={() => {
              shown.current = null;
              start(run.title, run.plan);
              setNow(Date.now());
            }}
          />
        </View>
      </View>
    );
  }

  const { phase } = position;
  const next = run.phases[index + 1];
  const tint = phase.kind === 'work' ? theme.accent : theme.highlight;
  const remaining = phase.duration_sec > 0 ? Math.min(1, second / phase.duration_sec) : 0;
  const title = phaseTitle(phase);
  const total = intervalTotalSec(run.phases);
  const elapsed = Math.floor(Math.max(0, elapsedMs(run, now) / 1000));
  const jump = (target: number) => {
    jumpToPhase(target);
    setNow(Date.now());
  };

  return (
    <ScrollView style={styles.fill}
      contentContainerStyle={[
        styles.screen,
        styles.scrollContent,
        {
          paddingLeft: insets.left + Spacing.three,
          paddingRight: insets.right + Spacing.three,
          paddingBottom: insets.bottom + Spacing.three,
        },
      ]}>
      <Panel>
        <View style={styles.runHeader}>
          <View style={styles.runMeta}>
            <ThemedText type="smallBold">{run.title}</ThemedText>
            <ThemedText type="small" themeColor="textSecondary">{phaseProgress(phase, run.plan)}</ThemedText>
          </View>
          <Pressable accessibilityRole="switch" accessibilityLabel={t('stitch.timerSound')}
            accessibilityState={{ checked: feedback.sound }}
            onPress={() => setPreferences({ intervalFeedback: { ...feedback, sound: !feedback.sound } })}
            style={({ pressed }) => [styles.transportStep, {
              backgroundColor: theme.backgroundSelected,
            }, pressed && styles.disabled]}>
            <Ionicons name={feedback.sound ? 'volume-high-outline' : 'volume-mute-outline'}
              size={22} color={theme.accent} />
          </Pressable>
        </View>
      </Panel>
      <View
        style={[styles.phase, { backgroundColor: theme.backgroundElement }]}
        accessibilityRole="timer"
        accessibilityLiveRegion="polite"
        accessibilityLabel={t('interval.left', { phase: title, time: formatDuration(t, second) })}>
        <ThemedText type="smallBold" style={[styles.phaseTitle, { color: tint, backgroundColor: theme.background }]}>
          {paused ? t('interval.paused') : title}
        </ThemedText>
        <View style={styles.ring}>
          <View pointerEvents="none" style={StyleSheet.absoluteFill}>
            <Svg width="100%" height="100%" viewBox="0 0 100 100" aria-hidden>
              <Circle cx={50} cy={50} r={RING_RADIUS} fill="none" stroke={theme.backgroundSelected} strokeWidth={5} />
              <Circle cx={50} cy={50} r={RING_RADIUS} fill="none" stroke={tint} strokeWidth={5}
                strokeLinecap="round" strokeDasharray={[RING_LENGTH, RING_LENGTH]}
                strokeDashoffset={RING_LENGTH * (1 - remaining)} transform="rotate(-90 50 50)" />
            </Svg>
          </View>
          <ThemedText type="metric" style={styles.time} numberOfLines={1} adjustsFontSizeToFit>
            {clock(second)}
          </ThemedText>
          {phase.kind !== 'prepare' && (
            <ThemedText type="small" themeColor="textSecondary">{phaseProgress(phase, run.plan)}</ThemedText>
          )}
        </View>
      </View>

      {next && (
        <ThemedText themeColor="textSecondary" style={[styles.next, { backgroundColor: theme.backgroundElement }]}>
          {t('interval.next', { phase: phaseTitle(next), time: formatDuration(t, next.duration_sec) })}
        </ThemedText>
      )}
      <Panel title={t('stitch.workoutProgress')}>
        <ThemedText type="small" themeColor="textSecondary">{clock(elapsed)} / {clock(total)}</ThemedText>
        <ProgressTrack label={t('stitch.workoutProgress')} value={elapsed / total * 100} />
        <View style={styles.timeline} aria-hidden>
          {run.phases.slice(Math.max(0, index - 7), Math.max(0, index - 7) + 16).map((entry) => (
            <View key={entry.start_sec} style={[styles.phaseMark, {
              backgroundColor: entry.start_sec <= phase.start_sec
                ? (entry.kind === 'work' ? theme.accent : theme.highlight)
                : theme.backgroundSelected,
            }]} />
          ))}
        </View>
      </Panel>

      {/* Everything is pressed with one hand, in the lower half of the screen. */}
      <View style={styles.actions}>
        <View style={styles.transport}>
          <Pressable accessibilityRole="button" accessibilityLabel={t('stitch.resetTimer')}
            onPress={() => {
              shown.current = null;
              restart();
              setNow(Date.now());
            }}
            style={({ pressed }) => [styles.transportStep, { backgroundColor: theme.backgroundSelected },
              pressed && styles.disabled]}>
            <Ionicons name="refresh-outline" size={21} color={theme.text} />
          </Pressable>
          <Pressable accessibilityRole="button" accessibilityLabel={t('stitch.previousPhase')}
            accessibilityState={{ disabled: index === 0 }} disabled={index === 0}
            onPress={() => jump(index - 1)}
            style={({ pressed }) => [styles.transportStep, { backgroundColor: theme.backgroundSelected },
              (index === 0 || pressed) && styles.disabled]}>
            <Ionicons name="play-skip-back-outline" size={21} color={theme.text} />
          </Pressable>
          <View style={styles.transportButton}>
            <Button compact title={t(paused ? 'interval.resume' : 'interval.pause')} onPress={() => {
              if (paused) resume();
              else pause();
              setNow(Date.now());
            }} />
          </View>
          <Pressable accessibilityRole="button" accessibilityLabel={t('stitch.nextPhase')}
            accessibilityState={{ disabled: !next }} disabled={!next} onPress={() => jump(index + 1)}
            style={({ pressed }) => [styles.transportStep, { backgroundColor: theme.backgroundSelected },
              (!next || pressed) && styles.disabled]}>
            <Ionicons name="play-skip-forward-outline" size={21} color={theme.text} />
          </Pressable>
        </View>
        <ConfirmButton title={t('interval.stop')} onConfirm={close} />
      </View>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  screen: {
    flex: 1,
    padding: Spacing.three,
    gap: Spacing.three,
    width: '100%',
    maxWidth: MaxContentWidth,
    alignSelf: 'center',
  },
  scrollContent: { flex: 0, flexGrow: 1 },
  runHeader: { flexDirection: 'row', alignItems: 'center', gap: Spacing.two },
  runMeta: { flex: 1, gap: Spacing.one },
  phase: {
    alignItems: 'center',
    justifyContent: 'center',
    gap: Spacing.two,
    borderRadius: Radius.card,
    padding: Spacing.three,
  },
  phaseTitle: {
    paddingVertical: Spacing.one,
    paddingHorizontal: Spacing.three,
    borderRadius: Radius.pill,
    overflow: 'hidden',
    textAlign: 'center',
  },
  ring: {
    width: '100%',
    maxWidth: 240,
    aspectRatio: 1,
    justifyContent: 'center',
    alignItems: 'center',
    paddingHorizontal: Spacing.four,
  },
  time: {
    fontSize: 72,
    lineHeight: 84,
    fontVariant: ['tabular-nums'],
  },
  next: {
    textAlign: 'center',
    borderRadius: Radius.field,
    padding: Spacing.two,
    overflow: 'hidden',
  },
  actions: {
    gap: Spacing.two,
  },
  transport: { flexDirection: 'row', justifyContent: 'center', alignItems: 'center', gap: Spacing.one },
  transportButton: { flex: 1, minWidth: 132 },
  transportStep: { width: 44, height: 44, borderRadius: Radius.field, alignItems: 'center', justifyContent: 'center' },
  disabled: { opacity: 0.4 },
  timeline: { flexDirection: 'row', gap: Spacing.one },
  phaseMark: { flex: 1, height: Spacing.one, borderRadius: Radius.pill },
  done: {
    alignItems: 'center',
    justifyContent: 'center',
  },
  doneTitle: {
    fontSize: 32,
    lineHeight: 40,
    fontWeight: 700,
  },
  doneActions: {
    alignSelf: 'stretch',
    gap: Spacing.two,
    marginTop: Spacing.four,
  },
});

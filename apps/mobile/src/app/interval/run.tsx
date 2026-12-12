import { AppIcon as Ionicons } from '@/components/app-icon';
import { intervalAt, intervalTotalSec } from '@mvp/domain';
import { useRouter } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { AppState, Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Svg, { Circle } from 'react-native-svg';

import { EntranceView } from '@/components/entrance';
import { ScreenGlow } from '@/components/gradients';
import { AnimatedNumber, AnimatedProgressPath, PageTransition, ScrollReveal } from '@/components/motion';
import { ScrollEdge } from '@/components/scroll-edge';
import { useScreenScroll } from '@/components/scroll-motion';
import { Button } from '@/components/button';
import { EmptyState } from '@/components/empty-state';
import { ThemedText } from '@/components/themed-text';
import { ConfirmButton, Panel, ProgressTrack } from '@/components/ui';
import { ContentLayout, Radius, Spacing, Typeface, Typography } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import { circleProgressPath } from '@/lib/motion';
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
  const trackScroll = useScreenScroll();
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
      <View style={[styles.fill, { marginLeft: insets.left, marginRight: insets.right }]}>
        <View style={[styles.screen, styles.done, { paddingBottom: insets.bottom + Spacing.lg }]}>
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
    <PageTransition>
      <ScrollEdge>
        <ScrollView onScroll={trackScroll} scrollEventThrottle={16} style={[styles.fill, { marginLeft: insets.left, marginRight: insets.right }]}
          contentContainerStyle={[
            styles.screen,
            styles.scrollContent,
            {
              paddingBottom: insets.bottom + Spacing.lg,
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
                  <AnimatedProgressPath path={circleProgressPath(50, RING_RADIUS)} length={RING_LENGTH}
                    progress={remaining} color={tint} width={5} />
                </Svg>
              </View>
              <AnimatedNumber value={clock(second)} style={styles.time} adjustsFontSizeToFit />
              {phase.kind !== 'prepare' && (
                <ThemedText type="small" themeColor="textSecondary">{phaseProgress(phase, run.plan)}</ThemedText>
              )}
            </View>
          </View>

          {next && (
            <Panel>
              <ThemedText themeColor="textSecondary" style={styles.next}>
                {t('interval.next', { phase: phaseTitle(next), time: formatDuration(t, next.duration_sec) })}
              </ThemedText>
            </Panel>
          )}
          <ScrollReveal>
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

          </ScrollReveal>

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
      </ScrollEdge>
    </PageTransition>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  screen: {
    flex: 1,
    ...ContentLayout.screen,
  },
  scrollContent: { flex: 0, flexGrow: 1 },
  runHeader: { flexDirection: 'row', alignItems: 'center', gap: Spacing.sm },
  runMeta: { flex: 1, gap: Spacing.xs },
  phase: {
    alignItems: 'center',
    justifyContent: 'center',
    gap: Spacing.sm,
    ...ContentLayout.card,
  },
  phaseTitle: {
    paddingVertical: Spacing.xs,
    paddingHorizontal: Spacing.lg,
    borderRadius: Radius.card,
    overflow: 'hidden',
    textAlign: 'center',
  },
  ring: {
    width: '100%',
    maxWidth: 240,
    aspectRatio: 1,
    justifyContent: 'center',
    alignItems: 'center',
    paddingHorizontal: Spacing.xxl,
  },
  time: {
    ...Typography.timer,
    fontFamily: Typeface.display,
    fontVariant: ['tabular-nums'],
  },
  next: { textAlign: 'center' },
  actions: {
    gap: Spacing.sm,
  },
  transport: { flexDirection: 'row', justifyContent: 'center', alignItems: 'center', gap: Spacing.xs },
  transportButton: { flex: 1, minWidth: 132 },
  transportStep: { width: 44, height: 44, borderRadius: Radius.control, alignItems: 'center', justifyContent: 'center' },
  disabled: { opacity: 0.4 },
  timeline: { flexDirection: 'row', gap: Spacing.xs },
  phaseMark: { flex: 1, height: Spacing.xs, borderRadius: Radius.card },
  done: {
    alignItems: 'center',
    justifyContent: 'center',
  },
  doneTitle: {
    ...Typography.title,
    fontWeight: 700,
  },
  doneActions: {
    alignSelf: 'stretch',
    gap: Spacing.sm,
    marginTop: Spacing.xxl,
  },
});

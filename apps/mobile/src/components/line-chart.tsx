import { useIsFocused } from 'expo-router';
import { useEffect, useId, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Platform, StyleSheet, View } from 'react-native';
import Animated, { cancelAnimation, Easing, useAnimatedProps, useReducedMotion, useSharedValue, withRepeat, withTiming } from 'react-native-reanimated';
import Svg, { Circle, Defs, Line, LinearGradient, Path, Polyline, Stop } from 'react-native-svg';

import { Typeface } from '@/constants/theme';
import { useColorScheme } from '@/hooks/use-color-scheme';
import { useLocale } from '@/hooks/use-locale';
import { useTheme } from '@/hooks/use-theme';

import { GraffitiIcon } from './graffiti-icon';
import { ThemedText } from './themed-text';

export interface ChartPoint {
  date: Date;
  value: number;
}

const HEIGHT = 176;
const GRID_TOP = 0.5;
const GRID_BOTTOM = HEIGHT - 1;
const AnimatedCircle = Animated.createAnimatedComponent(Circle);

/** Use three evenly spaced guides and leave breathing room around the recorded extremes. */
function chartTicks(low: number, high: number) {
  const range = high - low || Math.max(high * 0.1, 1);
  const rawStep = range * 0.75;
  const magnitude = 10 ** Math.floor(Math.log10(rawStep));
  const step = ([1, 2, 2.5, 5, 10].find((factor) => factor * magnitude >= rawStep) ?? 10) * magnitude;
  const top = Math.ceil((high + range * 0.2) / step) * step;
  const bottom = Math.max(0, Math.floor((low - range * 0.2) / step) * step);
  return [top, (top + bottom) / 2, bottom] as const;
}

/** Recorded values on a calendar axis, using the decorative chart from the Progress mockup. */
export function LineChart({ points, format, axis, unit, emptyMessage, active }: {
  points: readonly ChartPoint[];
  format: (value: number) => string;
  axis: string;
  unit?: string;
  emptyMessage?: string;
  active: boolean;
}) {
  const { t } = useTranslation();
  const theme = useTheme();
  const dark = useColorScheme() === 'dark';
  const locale = useLocale();
  const focused = useIsFocused();
  const reduced = useReducedMotion();
  const [width, setWidth] = useState(0);
  const id = `chart-${useId().replace(/[^\w-]/g, '')}`;
  const opacity = useSharedValue(1);
  const pulse = useAnimatedProps(() => ({ opacity: opacity.get() }));
  const first = points[0];
  const last = points.at(-1);
  const hasData = Boolean(last);

  useEffect(() => {
    if (!active || !focused || reduced || !hasData) return;
    opacity.set(withRepeat(withTiming(0.5, { duration: 1000, easing: Easing.inOut(Easing.ease) }), -1, true));
    return () => {
      cancelAnimation(opacity);
      opacity.set(1);
    };
  }, [active, focused, hasData, opacity, reduced]);

  const surface = { backgroundColor: theme.backgroundElement };
  const headingColor = { color: dark ? theme.textSecondary : '#3E4943' };
  if (!first || !last) {
    return emptyMessage ? (
      <View style={[styles.card, surface]}>
        <ThemedText type="small" style={headingColor}>{axis}</ThemedText>
        <ThemedText themeColor="textSecondary">{emptyMessage}</ThemedText>
      </View>
    ) : null;
  }

  const primary = dark ? theme.accent : '#005D42';
  const guide = dark ? theme.separator : '#DFE4DF';
  const outline = dark ? theme.textSecondary : '#6E7A73';
  const highlight = theme.highlight;
  const latest = format(last.value);
  const value = unit && latest.endsWith(unit) ? latest.slice(0, -unit.length).trimEnd() : latest;
  const values = points.map((point) => point.value);
  const low = Math.min(...values);
  const ticks = chartTicks(low, Math.max(...values));
  const start = first.date.getTime();
  const end = last.date.getTime();
  const date = new Intl.DateTimeFormat(locale, { month: 'long', day: 'numeric', year: 'numeric' });
  const shortDate = new Intl.DateTimeFormat(locale, {
    month: 'short', day: 'numeric',
    ...(first.date.getFullYear() === last.date.getFullYear() ? {} : { year: '2-digit' }),
  });
  const tickCount = width >= 240 ? 5 : 3;
  const showYear = first.date.getFullYear() !== last.date.getFullYear();
  const monthDay = new Intl.DateTimeFormat(locale, { month: 'long', day: 'numeric' });
  const dateLabels = [...new Set(Array.from({ length: tickCount }, (_, index) => {
    const tick = new Date(start + (end - start) * index / (tickCount - 1));
    const label = monthDay.format(tick);
    return showYear || (width < tickCount * 75 && label.length > 8) ? shortDate.format(tick) : label;
  }))];
  const x = (point: ChartPoint) => end === start ? width / 2
    : width * (15 + ((point.date.getTime() - start) / (end - start)) * 315) / 350;
  const y = (amount: number) => GRID_TOP + (ticks[0] - amount) / (ticks[0] - ticks[2]) * (GRID_BOTTOM - GRID_TOP);
  const latestY = y(last.value);
  const tagTop = latestY < 36 ? latestY + 9 : Math.max(9, latestY - 30);
  const line = points.map((point) => `${x(point)},${y(point.value)}`);
  const areaBottom = Math.max(152, y(low));
  const area = `${line.map((point, index) => `${index === 0 ? 'M' : 'L'} ${point}`).join(' ')} L ${x(last)},${areaBottom} L ${x(first)},${areaBottom} Z`;

  const monthAgo = new Date(last.date);
  monthAgo.setDate(monthAgo.getDate() - 30);
  const baseline = points.findLast((point) => point.date <= monthAgo) ?? first;
  const delta = last.value - baseline.value;
  const magnitude = format(Math.abs(delta));
  const signedDelta = `${magnitude === format(0) ? '' : delta < 0 ? '−' : '+'}${magnitude}`;

  return (
    <View style={[styles.card, surface]}>
      <View style={styles.header}>
        <View style={styles.summary}>
          <ThemedText type="small" style={headingColor}>{axis}</ThemedText>
          <View style={styles.stat}>
            <ThemedText type="metric" themeColor="highlight" numberOfLines={1} adjustsFontSizeToFit style={styles.value}>
              {value}
            </ThemedText>
            {unit && <ThemedText type="heading" themeColor="highlight" style={styles.unit}>{unit}</ThemedText>}
          </View>
        </View>
        {baseline !== last && (
          <View style={[styles.badge, { backgroundColor: theme.accentSoft }]}>
            <GraffitiIcon name="progress" color={primary} size={18} />
            <ThemedText type="small" style={[styles.change, { color: primary }]}>
              {t('progress.monthChange', { value: signedDelta })}
            </ThemedText>
          </View>
        )}
      </View>
      <View accessible accessibilityRole="image" accessibilityLabel={t('progress.axisSummary', {
        axis, start: date.format(first.date).replace(/\.$/, ''), end: date.format(last.date).replace(/\.$/, ''),
        initial: format(first.value), latest,
      })} style={styles.plot} onLayout={({ nativeEvent }) => setWidth(nativeEvent.layout.width)}>
        {width > 0 && (
          <>
            <Svg width={width} height={HEIGHT}>
              <Defs>
                <LinearGradient id={`${id}-area`} x1="0%" y1="0%" x2="0%" y2="100%">
                  <Stop offset="0%" stopColor={primary} stopOpacity={0.25} />
                  <Stop offset="100%" stopColor={primary} stopOpacity={0} />
                </LinearGradient>
                <LinearGradient id={`${id}-line`} gradientUnits="userSpaceOnUse" x1={width * 15 / 350} y1={0} x2={width * 330 / 350} y2={0}>
                  <Stop offset="0%" stopColor={primary} />
                  <Stop offset="70%" stopColor={primary} />
                  <Stop offset="100%" stopColor={highlight} />
                </LinearGradient>
              </Defs>
              {ticks.map((tick) => (
                <Line key={tick} x1={0} x2={width} y1={y(tick)} y2={y(tick)} stroke={guide} strokeOpacity={0.4} />
              ))}
              {points.length > 1 && <>
                <Path d={area} fill={`url(#${id}-area)`} />
                <Polyline points={line.join(' ')} fill="none" stroke={`url(#${id}-line)`}
                  strokeWidth={3.5} strokeLinecap="round" strokeLinejoin="round" />
              </>}
              {points.length <= 16 && points.slice(0, -1).map((point, index) => (
                <Circle key={index} cx={x(point)} cy={y(point.value)} r={4.5}
                  fill={theme.backgroundElement} stroke={primary} strokeWidth={2.5} />
              ))}
              <AnimatedCircle cx={x(last)} cy={latestY} r={6} animatedProps={pulse}
                fill={highlight} stroke={theme.backgroundElement} strokeWidth={2.5} />
            </Svg>
            {ticks.map((tick, index) => {
              const label = format(tick);
              if (ticks.slice(0, index).some((other) => format(other) === label)) return null;
              return <ThemedText key={tick} type="small" style={[styles.guide, {
                top: y(tick) + (index === ticks.length - 1 ? 0 : -7), color: outline, opacity: dark ? 0.7 : 0.4,
              }]}>{label}</ThemedText>;
            })}
            <View style={[styles.tag, { top: tagTop, backgroundColor: highlight },
              points.length === 1 && { right: width / 2 - 22 }]}>
              <ThemedText type="smallBold" themeColor="onHighlight" style={styles.tagText}>{latest}</ThemedText>
            </View>
            <View style={[styles.dates, dateLabels.length === 1 && styles.singleDate]}>
              {dateLabels.map((label, index) => (
                <ThemedText key={label} type="small" numberOfLines={1} adjustsFontSizeToFit
                  style={[styles.date, { color: index === dateLabels.length - 1 ? highlight : outline },
                    index === dateLabels.length - 1 && styles.latestDate]}>{label}</ThemedText>
              ))}
            </View>
          </>
        )}
      </View>
    </View>
  );
}

const shadow = Platform.select({
  web: { boxShadow: '0 1px 2px rgba(0, 0, 0, 0.05)' },
  default: { elevation: 1, shadowColor: '#000000', shadowOpacity: 0.05, shadowRadius: 2, shadowOffset: { width: 0, height: 1 } },
});
const tagShadow = Platform.select({
  web: { boxShadow: '0 4px 6px -1px rgba(0, 0, 0, 0.1), 0 2px 4px -2px rgba(0, 0, 0, 0.1)' },
  default: { elevation: 3, shadowColor: '#000000', shadowOpacity: 0.1, shadowRadius: 4, shadowOffset: { width: 0, height: 2 } },
});

const styles = StyleSheet.create({
  card: { width: '100%', borderRadius: 8, padding: 16, gap: 8, ...shadow },
  header: { flexDirection: 'row', alignItems: 'flex-start', justifyContent: 'space-between', gap: 4 },
  summary: { flex: 1, minWidth: 0, gap: 4 },
  stat: { flexDirection: 'row', alignItems: 'baseline', gap: 4 },
  value: { fontSize: 38, lineHeight: 48, includeFontPadding: false, letterSpacing: -0.95, flexShrink: 1 },
  unit: { fontSize: 26, lineHeight: 32, includeFontPadding: false, letterSpacing: 0.2 },
  badge: {
    flexDirection: 'row', alignItems: 'center', gap: 4, maxWidth: '59%', minHeight: 36,
    paddingHorizontal: 10, paddingVertical: 4, borderRadius: 12, ...shadow,
  },
  change: { flexShrink: 1, fontFamily: Typeface.bold, letterSpacing: -0.35 },
  plot: { height: HEIGHT, marginTop: 4 },
  guide: { position: 'absolute', right: 4, fontSize: 10, lineHeight: 14 },
  tag: {
    position: 'absolute', right: -4, borderRadius: 4, paddingHorizontal: 8,
    paddingVertical: 2, ...tagShadow,
  },
  tagText: { fontSize: 12, lineHeight: 15, letterSpacing: 0.6 },
  dates: {
    position: 'absolute', left: 0, right: 0, bottom: 0, flexDirection: 'row',
    justifyContent: 'space-between', alignItems: 'center', gap: 4,
  },
  singleDate: { justifyContent: 'center' },
  date: { fontSize: 11, lineHeight: 17, flexShrink: 1, textTransform: 'uppercase', fontFamily: Typeface.semibold },
  latestDate: { fontFamily: Typeface.bold },
});

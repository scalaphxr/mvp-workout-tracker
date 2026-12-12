import { AppIcon as Ionicons } from '@/components/app-icon';
import { BODY_WEIGHT_LIMITS } from '@mvp/schemas';
import { Redirect, useLocalSearchParams, useRouter } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Keyboard, KeyboardAvoidingView, Platform, Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Button } from '@/components/button';
import { ThemedText } from '@/components/themed-text';
import { TextField } from '@/components/ui';
import { ContentLayout, Layout, Radius, Spacing, Surface, Typography } from '@/constants/theme';
import { latestWeightBefore, loggedWeightOn, setWeight } from '@/data/body';
import { useLocale } from '@/hooks/use-locale';
import { useTheme } from '@/hooks/use-theme';
import { showWeightReceipt } from '@/hooks/use-weight-check-in';
import { allowReminders, haptic } from '@/lib/feedback';
import { formatNumber, toLocalDate } from '@/lib/format';
import { mutate, useLocal } from '@/lib/local';
import { usePreferences } from '@/lib/preferences';
import { syncNow } from '@/lib/sync';
import { fromUnits, toUnits, useUnits, useWeightFormat } from '@/lib/units';
import { weightCheckInTime, weightCheckInValue } from '@/lib/weight-check-in';
import { parseWeekDate } from '@/lib/week';

type Phase = 'entry' | 'offer' | 'denied';

export default function LogWeightScreen() {
  const { date, edit, source } = useLocalSearchParams<{ date?: string; edit?: string; source?: string }>();
  const selected = date ? parseWeekDate(date) : new Date();
  if (!selected || toLocalDate(selected) > toLocalDate(new Date())) return <Redirect href="/" />;
  const day = toLocalDate(selected);
  return <WeightSheet key={day} date={day} day={selected} edit={edit === '1'} receipt={source === 'home' || source === 'reminder'} />;
}

function WeightSheet({ date, day, edit, receipt }: { date: string; day: Date; edit: boolean; receipt: boolean }) {
  const { t } = useTranslation();
  const router = useRouter();
  const locale = useLocale();
  const theme = useTheme();
  const insets = useSafeAreaInsets();
  const units = useUnits();
  const formatWeight = useWeightFormat();
  const time = usePreferences((state) => state.reminders.weight.time);
  const existing = useLocal((ctx) => loggedWeightOn(ctx, date), [date]);
  const previous = useLocal((ctx) => latestWeightBefore(ctx, date), [date]);
  const [text, setText] = useState(() => edit && existing !== null ? formatNumber(toUnits(existing, units), locale, 1) : '');
  const [phase, setPhase] = useState<Phase>('entry');
  const [failed, setFailed] = useState(false);
  const [asking, setAsking] = useState(false);
  const saving = useRef(false);
  const requesting = useRef(false);
  const saved = useRef(false);
  const mounted = useRef(false);
  const value = weightCheckInValue(text, (amount) => fromUnits(amount, units));
  const alreadyLogged = phase === 'entry' && existing !== null && !edit;
  const showEntry = phase === 'entry' && !alreadyLogged;
  const title = phase === 'entry' ? alreadyLogged ? t('weight.checkIn.alreadyLogged')
    : edit && existing !== null ? t('weight.checkIn.edit') : t('weight.checkIn.log')
    : phase === 'offer' ? t('weight.checkIn.offerTitle') : t('weight.checkIn.permissionOff');
  const formattedDate = new Intl.DateTimeFormat(locale, { dateStyle: 'medium' }).format(day);
  const formattedTime = new Intl.DateTimeFormat(locale, { hour: 'numeric', minute: '2-digit' }).format(weightCheckInTime(day, time));

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      if (receipt && saved.current) showWeightReceipt(date);
    };
  }, [date, receipt]);

  function close() {
    if (requesting.current) return;
    Keyboard.dismiss();
    if (router.canGoBack()) router.back();
    else router.replace('/');
  }

  function save() {
    if (value === null || saving.current || alreadyLogged) return;
    saving.current = true;
    try {
      const didSave = mutate((ctx) => {
        // A sync could have brought in today's measurement while the field was open.
        if (!edit && loggedWeightOn(ctx, date) !== null) return false;
        setWeight(ctx, date, value);
        return true;
      });
      if (!didSave) return;
    } catch {
      saving.current = false;
      setFailed(true);
      return;
    }

    saved.current = true;
    Keyboard.dismiss();
    haptic('done');
    void syncNow();
    const preferences = usePreferences.getState();
    if (Platform.OS !== 'web' && !preferences.weightReminderOffered) {
      // Close out the first check-in, even if reminders were enabled in Settings first.
      try { preferences.set({ weightReminderOffered: true }); } catch { /* The measurement is already saved. */ }
      if (!preferences.reminders.weight.enabled) {
        setPhase('offer');
        return;
      }
    }
    close();
  }

  async function enable() {
    if (requesting.current) return;
    requesting.current = true;
    setAsking(true);
    const allowed = await allowReminders(t('reminders.channel')).catch(() => false);
    requesting.current = false;
    if (!mounted.current) return;
    setAsking(false);
    if (!allowed) {
      setPhase('denied');
      return;
    }
    const preferences = usePreferences.getState();
    try {
      preferences.set({ reminders: { ...preferences.reminders, weight: { ...preferences.reminders.weight, enabled: true } } });
    } catch {
      setFailed(true);
      return;
    }
    close();
  }

  return (
    <KeyboardAvoidingView style={styles.viewport} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      <Pressable accessible={false} importantForAccessibility="no" onPress={close} style={styles.backdrop} />
      <View pointerEvents="box-none" style={[styles.frame, { paddingTop: insets.top + Spacing.sm }]}>
        <View role="dialog" accessibilityLabel={title} accessibilityViewIsModal testID="weight-check-in-sheet"
          style={[styles.sheet, { backgroundColor: theme.backgroundElement }]}>
          <ScrollView bounces={false} keyboardShouldPersistTaps="handled" contentContainerStyle={[styles.content, {
            paddingBottom: Math.max(insets.bottom, Spacing.lg), paddingLeft: insets.left + Spacing.lg, paddingRight: insets.right + Spacing.lg,
          }]}>
            <View style={styles.header}>
              <View style={[styles.icon, { backgroundColor: theme.accentSoft }]}>
                <Ionicons name={showEntry ? 'scale-outline' : 'checkmark'} size={22} color={theme.accent} aria-hidden />
              </View>
              <View style={styles.heading}>
                <ThemedText type="section" accessibilityRole="header">{title}</ThemedText>
                {phase === 'entry' && <ThemedText type="small" themeColor="textSecondary">{formattedDate}</ThemedText>}
              </View>
              <Pressable accessibilityRole="button" accessibilityLabel={t('weight.checkIn.close')} disabled={asking} onPress={close}
                style={({ pressed }) => [styles.close, { backgroundColor: theme.background }, pressed && styles.pressed]}>
                <Ionicons name="close" size={21} color={theme.textSecondary} aria-hidden />
              </Pressable>
            </View>
            {showEntry ? <>
              <View style={styles.fields}>
                <ThemedText type="smallBold">{t(units === 'lb' ? 'weight.labelLb' : 'weight.label')}</ThemedText>
                <TextField testID="weight-check-in-input" label={t(units === 'lb' ? 'weight.labelLb' : 'weight.label')}
                  value={text} onChangeText={(next) => { setText(next); setFailed(false); }} autoFocus
                  inputMode="decimal" returnKeyType="done" onSubmitEditing={save} maxLength={9} placeholder="—"
                  style={[styles.input, { backgroundColor: theme.background }]} />
                {previous && <ThemedText type="small" themeColor="textSecondary">{t('weight.checkIn.previous', {
                  weight: formatWeight(previous.weight_kg),
                })}</ThemedText>}
                {text.trim() !== '' && value === null && <ThemedText type="small" themeColor="danger" accessibilityLiveRegion="polite">
                  {t('weight.invalid', { min: formatWeight(BODY_WEIGHT_LIMITS.min), max: formatWeight(BODY_WEIGHT_LIMITS.max) })}
                </ThemedText>}
              </View>
              <Button title={t('weight.save')} onPress={save} disabled={value === null} testID="weight-check-in-save" />
            </> : alreadyLogged ? <>
              <ThemedText accessibilityLiveRegion="polite" themeColor="accent" type="smallBold">
                {t('weight.checkIn.saved', { weight: formatWeight(existing) })}
              </ThemedText>
              <Button title={t('weight.checkIn.done')} onPress={close} />
            </> : <>
              {existing !== null && <ThemedText accessibilityLiveRegion="polite" type="smallBold" themeColor="accent">
                {t('weight.checkIn.saved', { weight: formatWeight(existing) })}
              </ThemedText>}
              <ThemedText themeColor="textSecondary">{phase === 'offer'
                ? t('weight.checkIn.offerBody', { time: formattedTime }) : t('reminders.denied')}</ThemedText>
              {phase === 'offer' ? <View style={styles.actions}>
                <Button title={t('weight.checkIn.enable')} loading={asking} onPress={() => void enable()} />
                <Button title={t('weight.checkIn.notNow')} variant="secondary" disabled={asking} onPress={close} />
              </View> : <Button title={t('weight.checkIn.done')} onPress={close} />}
            </>}
            {failed && <ThemedText type="small" themeColor="danger" accessibilityRole="alert">
              {t(phase === 'entry' ? 'weight.saveError' : 'weight.checkIn.reminderError')}
            </ThemedText>}
          </ScrollView>
        </View>
      </View>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  viewport: { flex: 1, justifyContent: 'flex-end' },
  backdrop: { ...StyleSheet.absoluteFill, backgroundColor: Surface.scrim },
  frame: { ...ContentLayout.frame, flexShrink: 1 },
  sheet: { flexShrink: 1, borderTopLeftRadius: Radius.modal, borderTopRightRadius: Radius.modal, overflow: 'hidden' },
  content: { paddingTop: Spacing.lg, gap: Spacing.md },
  header: { flexDirection: 'row', alignItems: 'center', gap: Spacing.sm },
  icon: { width: Layout.touchTarget, height: Layout.touchTarget, borderRadius: Radius.control, alignItems: 'center', justifyContent: 'center' },
  heading: { flex: 1, minWidth: 0 },
  close: { width: Layout.touchTarget, height: Layout.touchTarget, borderRadius: Radius.control, alignItems: 'center', justifyContent: 'center' },
  pressed: { opacity: 0.65 },
  fields: { gap: Spacing.xs },
  input: { fontSize: Typography.heading.fontSize, textAlign: 'center', fontVariant: ['tabular-nums'] },
  actions: { gap: Spacing.sm },
});

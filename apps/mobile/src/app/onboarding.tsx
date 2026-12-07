import { type Href, useRouter } from 'expo-router';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Image, ScrollView, StyleSheet, View } from 'react-native';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';

import { EntranceView } from '@/components/entrance';
import { ScreenGlow } from '@/components/gradients';
import { Button } from '@/components/button';
import { NutritionSetupForm } from '@/components/nutrition-setup-form';
import { ThemedText } from '@/components/themed-text';
import { Card, LinkRow } from '@/components/ui';
import { ContentLayout, Radius, Spacing, Typography } from '@/constants/theme';
import { createProgram } from '@/data/programs';
import { useTheme } from '@/hooks/use-theme';
import { mutate, useActiveProgram } from '@/lib/local';
import { usePreferences } from '@/lib/preferences';

const SLIDES = [
  { key: 'gym', picture: require('@/assets/images/onboarding/training.png') },
  { key: 'progress', picture: require('@/assets/images/onboarding/progress.png') },
  { key: 'offline', picture: require('@/assets/images/onboarding/offline.png') },
] as const;

/**
 * First launch: introductions, nutrition setup, then the available ways to start training.
 */
export default function OnboardingScreen() {
  const { t } = useTranslation();
  const theme = useTheme();
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const setActive = useActiveProgram((state) => state.set);
  const [slide, setSlide] = useState(0);

  const finish = (next: Href | null) => {
    usePreferences.getState().set({ onboarded: true });
    router.replace('/');
    if (next) router.push(next);
  };

  const ownProgram = () => {
    const program = mutate((ctx) =>
      createProgram(ctx, {
        title: t('programs.newTitle'),
        firstDayTitle: t('programs.dayTitle', { number: 1 }),
      }),
    );
    setActive(program.id);
    finish({ pathname: '/program/[id]', params: { id: program.id } });
  };

  const current = SLIDES[slide];
  if (slide === SLIDES.length) {
    const continueToPrograms = () => setSlide(SLIDES.length + 1);
    return (
      <SafeAreaView edges={['top']} style={[styles.fill, { backgroundColor: theme.background }]}>
        <NutritionSetupForm onSave={continueToPrograms} onSkip={continueToPrograms} />
      </SafeAreaView>
    );
  }
  return (
    <EntranceView screen style={[styles.fill, {
      backgroundColor: theme.background,
      paddingLeft: insets.left,
      paddingRight: insets.right,
    }]}>
      <ScreenGlow />
      <View
        style={[
          styles.screen,
          {
            paddingTop: insets.top + Spacing.xxxl,
            paddingBottom: insets.bottom + Spacing.lg,
          },
        ]}>
        {current ? (
          <>
            <EntranceView key={current.key} style={styles.slide}>
              <Image source={current.picture} style={styles.picture} accessibilityIgnoresInvertColors />
              <ThemedText type="heading" style={styles.title}>{t(`onboarding.${current.key}Title`)}</ThemedText>
              <ThemedText themeColor="textSecondary" style={styles.text}>
                {t(`onboarding.${current.key}Text`)}
              </ThemedText>
            </EntranceView>
            <View style={styles.dots} accessibilityLabel={t('onboarding.step', { step: slide + 1, total: SLIDES.length })}>
              {SLIDES.map((item, index) => (
                <View
                  key={item.key}
                  style={[
                    styles.dot,
                    { backgroundColor: index === slide ? theme.accent : theme.backgroundSelected },
                  ]}
                />
              ))}
            </View>
            <View style={styles.actions}>
              <Button title={t('onboarding.next')} onPress={() => setSlide(slide + 1)} />
              <Button variant="secondary" title={t('onboarding.skip')} onPress={() => setSlide(SLIDES.length)} />
            </View>
          </>
        ) : (
          <ScrollView contentContainerStyle={styles.choices} showsVerticalScrollIndicator={false}>
            <View
              accessible
              accessibilityLabel={t('onboarding.step', { step: SLIDES.length + 2, total: SLIDES.length + 2 })}
              style={styles.steps}>
              {Array.from({ length: SLIDES.length + 2 }, (_, index) => (
                <View key={index} style={[styles.step, { backgroundColor: theme.accent }]} />
              ))}
            </View>
            <View style={styles.introduction}>
              <ThemedText type="largeTitle" accessibilityRole="header">{t('onboarding.startTitle')}</ThemedText>
              <ThemedText themeColor="textSecondary">
                {t('onboarding.startText')}
              </ThemedText>
            </View>
            <Card><LinkRow icon="sparkles-outline" title={t('questionnaire.open')}
              subtitle={t('stitch.onboardSurvey')} onPress={() => finish('/questionnaire')} /></Card>
            <Card><LinkRow icon="document-text-outline" title={t('importText.open')}
              subtitle={t('stitch.onboardImport')} onPress={() => finish('/import-text')} /></Card>
            <Card><LinkRow icon="barbell-outline" title={t('onboarding.own')}
              subtitle={t('stitch.onboardOwn')} onPress={ownProgram} /></Card>
            <Card><LinkRow icon="key-outline" title={t('programs.enterCode')}
              subtitle={t('stitch.onboardCode')} onPress={() => finish('/code')} /></Card>
            <Button variant="secondary" title={t('onboarding.later')} onPress={() => finish(null)} />
          </ScrollView>
        )}
      </View>
    </EntranceView>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  screen: {
    flex: 1,
    ...ContentLayout.screen,
  },
  slide: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    gap: Spacing.lg,
  },
  picture: {
    width: 200,
    height: 200,
    marginBottom: Spacing.sm,
  },
  choices: { gap: Spacing.sm },
  introduction: { gap: Spacing.xs, marginVertical: Spacing.sm },
  steps: { flexDirection: 'row', gap: Spacing.xs },
  step: { flex: 1, height: Spacing.xs, borderRadius: Radius.card },
  title: {
    ...Typography.title,
    fontWeight: 700,
    textAlign: 'center',
  },
  text: {
    ...Typography.body,
    textAlign: 'center',
  },
  dots: {
    flexDirection: 'row',
    justifyContent: 'center',
    gap: Spacing.sm,
  },
  dot: {
    width: 8,
    height: 8,
    borderRadius: Radius.control,
  },
  actions: {
    gap: Spacing.sm,
  },
});

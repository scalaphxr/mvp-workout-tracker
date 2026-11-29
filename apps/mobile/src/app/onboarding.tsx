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
import { Pictures } from '@/constants/pictures';
import { MaxContentWidth, Radius, Spacing } from '@/constants/theme';
import { createProgram } from '@/data/programs';
import { useTheme } from '@/hooks/use-theme';
import { mutate, useActiveProgram } from '@/lib/local';
import { usePreferences } from '@/lib/preferences';

const SLIDES = [
  { key: 'gym', picture: Pictures.dumbbell },
  { key: 'progress', picture: Pictures.trophy },
  { key: 'offline', picture: Pictures.clipboard },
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
    <EntranceView screen style={[styles.fill, { backgroundColor: theme.background }]}>
      <ScreenGlow />
      <View
        style={[
          styles.screen,
          { paddingTop: insets.top + Spacing.five },
          { paddingBottom: insets.bottom + Spacing.three },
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
    paddingHorizontal: Spacing.four,
    gap: Spacing.four,
    width: '100%',
    maxWidth: MaxContentWidth,
    alignSelf: 'center',
  },
  slide: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    gap: Spacing.three,
  },
  picture: {
    width: 200,
    height: 200,
    marginBottom: Spacing.two,
  },
  choices: { gap: Spacing.two },
  introduction: { gap: Spacing.one, marginVertical: Spacing.two },
  steps: { flexDirection: 'row', gap: Spacing.one },
  step: { flex: 1, height: Spacing.one, borderRadius: Radius.pill },
  title: {
    fontSize: 28,
    lineHeight: 34,
    fontWeight: 700,
    textAlign: 'center',
  },
  text: {
    fontSize: 17,
    lineHeight: 24,
    textAlign: 'center',
  },
  dots: {
    flexDirection: 'row',
    justifyContent: 'center',
    gap: Spacing.two,
  },
  dot: {
    width: 8,
    height: 8,
    borderRadius: 4,
  },
  actions: {
    gap: Spacing.two,
  },
});

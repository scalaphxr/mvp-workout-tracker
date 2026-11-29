import Ionicons from '@expo/vector-icons/Ionicons';
import { pickMedia } from '@mvp/domain';
import type { Muscle } from '@mvp/schemas';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { type ReactNode, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Pressable, StyleSheet, View } from 'react-native';

import { EmptyState } from '@/components/empty-state';
import { Button } from '@/components/button';
import { ExerciseVideo } from '@/components/exercise-video';
import { MuscleMap } from '@/components/muscle-map';
import { ThemedText } from '@/components/themed-text';
import { ThemedView } from '@/components/themed-view';
import { Screen, ScreenActions } from '@/components/ui';
import { MaxContentWidth, Radius, Spacing } from '@/constants/theme';
import { useLocale } from '@/hooks/use-locale';
import { useTheme } from '@/hooks/use-theme';
import { useCatalog } from '@/lib/catalog';
import { usePreferences } from '@/lib/preferences';
import { addExerciseToActiveWorkout } from '@/lib/workout';

export default function ExerciseScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { t } = useTranslation();
  const theme = useTheme();
  const locale = useLocale();
  const router = useRouter();
  const { exerciseById, exerciseBySlug, muscleByCode, equipmentByCode } = useCatalog();
  const favorites = usePreferences((state) => state.favoriteExerciseIds);
  const setPreferences = usePreferences((state) => state.set);
  const [expanded, setExpanded] = useState(false);

  const exercise = exerciseById.get(id);
  if (!exercise) {
    return <EmptyState title={t('exercise.notFoundTitle')} text={t('exercise.notFoundText')} />;
  }

  const text = exercise.translations[locale];
  const favorite = favorites.includes(id);
  const muscles = (codes: readonly string[]) =>
    codes.flatMap((code) => muscleByCode.get(code) ?? []);
  const primary = muscles(exercise.primary_muscles);
  const secondary = muscles(exercise.secondary_muscles);
  const names = (list: readonly Muscle[]) => list.map((muscle) => muscle.name[locale]).join(', ');

  const media = pickMedia(exercise, locale);
  const equipment = exercise.equipment.flatMap((code) => equipmentByCode.get(code) ?? []);
  const alternatives = [...exercise.alternatives]
    .sort((a, b) => b.priority - a.priority)
    .flatMap((alternative) => exerciseBySlug.get(alternative.slug) ?? []);
  const tags = [
    t(`level.${exercise.level}`),
    exercise.kind === 'strength' ? t(`mechanics.${exercise.mechanics}`) : t(`kind.${exercise.kind}`),
  ];

  return (
    <Screen contentContainerStyle={styles.content} footer={(
      <ScreenActions>
        <Button title={t('stitch.addToWorkout')} onPress={() => {
          const sessionId = addExerciseToActiveWorkout(exercise.id);
          router.navigate({ pathname: '/workout/[id]', params: { id: sessionId } });
        }} />
      </ScreenActions>
    )}>
      <View style={styles.titleBlock}>
        <View style={styles.titleRow}>
          <ThemedText type="largeTitle" accessibilityRole="header" style={styles.title}>{text.name}</ThemedText>
          <Pressable accessibilityRole="togglebutton" accessibilityState={{ checked: favorite }}
            accessibilityLabel={t('stitch.favoriteExercise')}
            onPress={() => setPreferences({
              favoriteExerciseIds: favorite ? favorites.filter((entry) => entry !== id) : [...favorites, id],
            })}
            style={({ pressed }) => [styles.favorite, {
              backgroundColor: favorite ? theme.accentSoft : theme.backgroundElement,
            }, pressed && styles.pressed]}>
            <Ionicons name={favorite ? 'heart' : 'heart-outline'} color={theme.accent} size={22} />
          </Pressable>
        </View>
        <View style={styles.tags}>
          {tags.map((tag) => (
            <ThemedView key={tag} type="backgroundElement" style={styles.tag}>
              <ThemedText type="small">{tag}</ThemedText>
            </ThemedView>
          ))}
        </View>
      </View>

      {media && (
        <View style={styles.block}>
          <ExerciseVideo media={media} />
          {media.lang !== locale && (
            <ThemedText type="small" themeColor="textSecondary">{t('exercise.videoInOtherLanguage')}</ThemedText>
          )}
        </View>
      )}

      <Section title={t('summary.muscles')}>
      <MuscleMap
        primary={primary}
        secondary={secondary}
        label={
          secondary.length > 0
            ? t('exercise.mapLabel', { primary: names(primary), secondary: names(secondary) })
            : t('exercise.mapLabelPrimaryOnly', { primary: names(primary) })
        }
      />
      <View style={styles.legend}>
        <LegendRow color={theme.musclePrimary} title={t('exercise.primaryMuscles')}>
          {names(primary)}
        </LegendRow>
        {secondary.length > 0 && (
          <LegendRow color={theme.muscleSecondary} title={t('exercise.secondaryMuscles')}>
            {names(secondary)}
          </LegendRow>
        )}
      </View>
      </Section>

      <ThemedText>{text.description}</ThemedText>

      <Section title={t('exercise.equipment')}>
        <ThemedText>
          {equipment.length > 0
            ? equipment.map((item) => item.name[locale]).join(', ')
            : t('exercise.noEquipment')}
        </ThemedText>
      </Section>

      <Section title={t('exercise.technique')}>
        {text.technique_steps.map((step, index) => (
          <View key={step} style={styles.listItem}>
            <ThemedText type="smallBold" themeColor="textSecondary" style={styles.marker}>
              {index + 1}
            </ThemedText>
            <ThemedText style={styles.listText}>{step}</ThemedText>
          </View>
        ))}
      </Section>

      {text.common_mistakes.length > 0 && (
        <Section title={t('exercise.mistakes')}>
          {text.common_mistakes.map((mistake) => (
            <View key={mistake} style={styles.listItem}>
              <ThemedText themeColor="textSecondary" style={styles.marker}>
                •
              </ThemedText>
              <ThemedText style={styles.listText}>{mistake}</ThemedText>
            </View>
          ))}
        </Section>
      )}

      {text.warnings.length > 0 && (
        <Section title={t('exercise.warnings')}>
          {text.warnings.map((warning) => (
            <ThemedText key={warning} themeColor="danger">
              {warning}
            </ThemedText>
          ))}
        </Section>
      )}

      {alternatives.length > 0 && (
        <Section title={t('exercise.alternatives')}>
          <ThemedView type="backgroundElement" style={styles.alternatives}>
            {(expanded ? alternatives : alternatives.slice(0, 3)).map((alternative) => (
              <Pressable
                key={alternative.id}
                accessibilityRole="button"
                onPress={() =>
                  router.push({ pathname: '/exercise/[id]', params: { id: alternative.id } })
                }
                style={({ pressed }) => [styles.alternative, pressed && styles.pressed]}>
                <ThemedText style={styles.listText}>{alternative.translations[locale].name}</ThemedText>
                <Ionicons name="chevron-forward" size={20} color={theme.textSecondary} />
              </Pressable>
            ))}
          </ThemedView>
          {alternatives.length > 3 && (
            <Button variant="secondary" title={t(expanded ? 'stitch.fewerAlternatives' : 'stitch.allAlternatives',
              { count: alternatives.length })} aria-expanded={expanded} onPress={() => setExpanded((value) => !value)} />
          )}
        </Section>
      )}
    </Screen>
  );
}

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <ThemedView type="backgroundElement" style={styles.sectionCard}>
      <ThemedText type="section" accessibilityRole="header" style={styles.sectionTitle}>{title}</ThemedText>
      {children}
    </ThemedView>
  );
}

function LegendRow({ color, title, children }: { color: string; title: string; children: string }) {
  return (
    <View style={styles.legendRow}>
      <View style={[styles.swatch, { backgroundColor: color }]} />
      <ThemedText type="small" style={styles.listText}>
        <ThemedText type="smallBold">{title}: </ThemedText>
        {children}
      </ThemedText>
    </View>
  );
}

const styles = StyleSheet.create({
  sectionCard: { borderRadius: Radius.card, gap: Spacing.two, padding: Spacing.three },
  content: {
    padding: Spacing.three,
    paddingBottom: Spacing.five,
    gap: Spacing.four,
    width: '100%',
    maxWidth: MaxContentWidth,
    alignSelf: 'center',
  },
  titleBlock: {
    gap: Spacing.two,
  },
  titleRow: { flexDirection: 'row', alignItems: 'flex-start', gap: Spacing.two },
  favorite: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center', borderRadius: Radius.field },
  title: {
    flex: 1,
    fontSize: 28,
    lineHeight: 34,
    fontWeight: 700,
  },
  tags: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: Spacing.two,
  },
  tag: {
    paddingHorizontal: Spacing.two + Spacing.one,
    paddingVertical: Spacing.one,
    borderRadius: Spacing.two,
  },
  legend: {
    gap: Spacing.two,
  },
  legendRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: Spacing.two,
  },
  swatch: {
    width: 12,
    height: 12,
    borderRadius: 6,
    marginTop: 4,
  },
  block: {
    gap: Spacing.two,
  },
  sectionTitle: {
    fontSize: 20,
    lineHeight: 28,
    fontWeight: 600,
  },
  listItem: {
    flexDirection: 'row',
    gap: Spacing.two,
  },
  marker: {
    width: 20,
    lineHeight: 24,
    textAlign: 'center',
  },
  listText: {
    flex: 1,
  },
  alternatives: {
    borderRadius: Radius.card,
    paddingHorizontal: Spacing.three,
  },
  alternative: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.two,
    minHeight: 56,
  },
  pressed: {
    opacity: 0.6,
  },
});

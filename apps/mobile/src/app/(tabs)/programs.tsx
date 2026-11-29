import { useRouter } from 'expo-router';
import { useTranslation } from 'react-i18next';
import Ionicons from '@expo/vector-icons/Ionicons';
import { Pressable, StyleSheet, View } from 'react-native';

import { Button } from '@/components/button';
import { ThemedText } from '@/components/themed-text';
import { Card, CardLabel, LinkRow, PictureNote, ProgressTrack, Screen, Section, Tile, TileGrid } from '@/components/ui';
import { Pictures } from '@/constants/pictures';
import { Radius, Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import { createProgram, getProgramTree, listPrograms } from '@/data/programs';
import { activeSession, nextWorkout, startSession } from '@/data/sessions';
import { mutate, useActiveProgram, useLocal } from '@/lib/local';

export default function ProgramsScreen() {
  const { t } = useTranslation();
  const router = useRouter();
  const theme = useTheme();
  const activeId = useActiveProgram((state) => state.id);
  const next = useLocal((ctx) => activeId ? nextWorkout(ctx, activeId) : null, [activeId]);
  const setActive = useActiveProgram((state) => state.set);
  const programs = useLocal((ctx) =>
    listPrograms(ctx).map((program) => {
      const tree = getProgramTree(ctx, program.id);
      return {
        program,
        days: tree?.days.filter((day) => day.kind === 'regular').length ?? 0,
        exercises: tree?.items.length ?? 0,
        dayIdsWithExercises: new Set(tree?.items.map((item) => item.program_day_id)),
        everySessionDayId: tree?.days.find((day) => day.kind === 'every_session')?.id,
      };
    }),
  );

  const open = (id: string) => router.push({ pathname: '/program/[id]', params: { id } });

  const create = () => {
    const program = mutate((ctx) =>
      createProgram(ctx, {
        title: t('programs.newTitle'),
        firstDayTitle: t('programs.dayTitle', { number: 1 }),
      }),
    );
    // The first program is the one to train by.
    if (programs.length === 0) setActive(program.id);
    open(program.id);
  };

  const describe = ({ days, exercises }: (typeof programs)[number]) =>
    `${t('programs.days', { count: days })}, ${t('programs.exercises', { count: exercises })}`;
  const row = (entry: (typeof programs)[number]) => (
    <LinkRow
      key={entry.program.id}
      icon="list"
      title={entry.program.title}
      subtitle={describe(entry)}
      onPress={() => open(entry.program.id)}
    />
  );

  const active = programs.find(({ program }) => program.id === activeId);
  const others = programs.filter((entry) => entry !== active);

  return (
    <Screen title="" showReminders>
      <View style={styles.intro}>
        <View style={styles.headingRow}>
          <ThemedText type="largeTitle" style={styles.grow} accessibilityRole="header">{t('tabs.programs')}</ThemedText>
          <View style={[styles.count, { backgroundColor: theme.backgroundSelected }]}>
            <ThemedText type="smallBold">{t('stitch.programCount', { count: programs.length })}</ThemedText>
          </View>
        </View>
        <ThemedText type="small" themeColor="textSecondary">{t('stitch.programsIntro')}</ThemedText>
      </View>
      {programs.length === 0 && (
        <PictureNote picture={Pictures.calendar} title={t('programs.emptyTitle')} text={t('programs.emptyText')} />
      )}

      {/* The program trained by, large: the one the Today tab takes its next workout from. */}
      {active && (
        <View style={[styles.hero, { backgroundColor: theme.backgroundElement }]}>
          <View style={styles.heroMeta}>
            <CardLabel icon="checkmark-circle" title={t('programs.active')} color={theme.accent} />
            {next && (
              <ThemedText type="small" themeColor="textSecondary">{t('today.cycle', { cycle: next.cycle })}</ThemedText>
            )}
          </View>
          <ThemedText type="largeTitle" numberOfLines={3}>{active.program.title}</ThemedText>
          <ThemedText themeColor="textSecondary">{describe(active)}</ThemedText>
          {next && <ThemedText type="small" themeColor="textSecondary">{next.day.title}</ThemedText>}
          {next && (
            <View style={styles.progress}>
              <ThemedText type="smallBold">{t('stitch.programProgress')}</ThemedText>
              <ProgressTrack label={t('stitch.programProgress')}
                value={next.days.findIndex((day) => day.id === next.day.id) / next.days.length * 100} />
            </View>
          )}
          <View style={styles.heroActions}>
            <View style={styles.grow}>
              <Button compact title={t('stitch.continueProgram')} onPress={() => {
                if (!next || (!active.dayIdsWithExercises.has(next.day.id) &&
                  (!active.everySessionDayId || !active.dayIdsWithExercises.has(active.everySessionDayId)))) {
                  return open(active.program.id);
                }
                const session = mutate((ctx) => activeSession(ctx) ?? startSession(ctx, active.program.id, next.day.id));
                router.navigate({ pathname: '/workout/[id]', params: { id: session.id } });
              }} />
            </View>
            <Pressable accessibilityRole="button" accessibilityLabel={t('stitch.manageProgram')}
              onPress={() => open(active.program.id)}
              style={({ pressed }) => [styles.heroOpen, { backgroundColor: theme.backgroundSelected }, pressed && styles.pressed]}>
              <Ionicons name="options-outline" size={22} color={theme.text} />
            </Pressable>
          </View>
        </View>
      )}
      {others.length > 0 && (
        <Section title={active ? t('programs.others') : t('tabs.programs')}>
          {others.map((entry) => <Card key={entry.program.id}>{row(entry)}</Card>)}
        </Section>
      )}

      <Button variant="contrast" title={t('programs.create')} onPress={create} />
      <Card><LinkRow icon="qr-code" title={t('programs.enterCode')} onPress={() => router.push('/code')} /></Card>

      <Section title={t('programs.ways')}>
        <TileGrid>
          <Tile
            icon="sparkles"
            color={theme.accent}
            picture={Pictures.clipboard}
            title={t('questionnaire.open')}
            onPress={() => router.push('/questionnaire')}
          />
          <Tile
            icon="body"
            color={theme.accent}
            picture={Pictures.arm}
            title={t('focus.open')}
            onPress={() => router.push('/focus')}
          />
        </TileGrid>
        <Card>
          <LinkRow
            icon="document-text"
            title={t('importText.open')}
            onPress={() => router.push('/import-text')}
          />
        </Card>
      </Section>
    </Screen>
  );
}

const styles = StyleSheet.create({
  intro: { gap: Spacing.one },
  headingRow: { flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: Spacing.two },
  count: { paddingHorizontal: Spacing.two, paddingVertical: Spacing.one, borderRadius: Radius.pill },
  progress: { gap: Spacing.one },
  hero: {
    gap: Spacing.two,
    padding: Spacing.three + Spacing.one,
    borderRadius: Radius.card,
    overflow: 'hidden',
  },
  heroMeta: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'space-between',
    gap: Spacing.two,
  },
  heroOpen: {
    alignItems: 'center',
    justifyContent: 'center',
    minHeight: 44,
    minWidth: 44,
    borderRadius: Radius.field,
  },
  heroActions: { flexDirection: 'row', alignItems: 'stretch', gap: Spacing.two, marginTop: Spacing.one },
  grow: { flex: 1 },
  pressed: {
    opacity: 0.75,
  },
});

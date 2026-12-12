import { AppIcon as Ionicons } from '@/components/app-icon';
import { isAvailable } from '@mvp/domain';
import type { ProgramDayRow, ProgramItemRow } from '@mvp/schemas';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Pressable, StyleSheet, View } from 'react-native';

import { Button } from '@/components/button';
import { Chip } from '@/components/chip';
import { EmptyState } from '@/components/empty-state';
import { SupersetBlock } from '@/components/superset-block';
import { ThemedText } from '@/components/themed-text';
import { ThemedView } from '@/components/themed-view';
import { CardLabel, ConfirmButton, Panel, Screen, ScreenActions, Section, TextField } from '@/components/ui';
import { ContentLayout, Layout, Radius, Spacing, Typography } from '@/constants/theme';
import {
  addDay,
  deleteDay,
  deleteProgram,
  getProgramTree,
  moveDay,
  moveItem,
  renameDay,
  updateProgram,
} from '@/data/programs';
import { nextWorkout, startSession } from '@/data/sessions';
import { useLocale } from '@/hooks/use-locale';
import { useTheme } from '@/hooks/use-theme';
import { useCatalog } from '@/lib/catalog';
import { formatDuration, formatItemPlan } from '@/lib/format';
import { useGym } from '@/lib/gym';
import { mutate, useActiveProgram, useLocal } from '@/lib/local';

export default function ProgramScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { t } = useTranslation();
  const router = useRouter();
  const tree = useLocal((ctx) => getProgramTree(ctx, id), [id]);
  const next = useLocal((ctx) => tree ? nextWorkout(ctx, id) : null, [id, tree !== null]);
  const activeId = useActiveProgram((state) => state.id);
  const setActive = useActiveProgram((state) => state.set);
  // Saved as it is typed; an empty title is not saved and the last good one stays.
  const [title, setTitle] = useState(tree?.program.title ?? '');
  const [selectedDay, selectDay] = useState<string | null>(null);

  if (!tree) {
    return <EmptyState title={t('program.notFoundTitle')} text={t('program.notFoundText')} />;
  }
  const { program } = tree;
  const regular = tree.days.filter((day) => day.kind === 'regular');
  const block = tree.days.find((day) => day.kind === 'every_session');
  const itemsOf = (day: ProgramDayRow) => tree.items.filter((item) => item.program_day_id === day.id);
  const day = regular.find((entry) => entry.id === selectedDay) ?? next?.day ?? regular[0];
  const dayIndex = day ? regular.findIndex((entry) => entry.id === day.id) : -1;

  const rename = (text: string) => {
    setTitle(text);
    if (text.trim()) mutate((ctx) => updateProgram(ctx, program.id, { title: text }));
  };

  return (
    <Screen contentContainerStyle={styles.content} footer={day && (itemsOf(day).length > 0 || (block && itemsOf(block).length > 0)) ? (
      <ScreenActions>
        <Button compact title={t('today.start')} onPress={() => {
          const session = mutate((ctx) => startSession(ctx, program.id, day.id));
          router.push({ pathname: '/workout/[id]', params: { id: session.id } });
        }} />
      </ScreenActions>
    ) : undefined}>
      <Panel>
        {program.id === activeId && <CardLabel icon="checkmark-circle" title={t('program.isActive')} />}
        <ThemedText type="largeTitle" accessibilityRole="header">{program.title}</ThemedText>
        <ThemedText type="small" themeColor="textSecondary">
          {t('programs.days', { count: regular.length })} · {t('programs.exercises', { count: tree.items.length })}
          {next ? ` · ${t('today.cycle', { cycle: next.cycle })}` : ''}
        </ThemedText>
        <TextField
          label={t('program.titleLabel')}
          value={title}
          onChangeText={rename}
          maxLength={120}
          style={styles.field}
        />
        {program.forked_from_id !== null && (
          <ThemedText type="small" themeColor="textSecondary">
            {t('program.forked')}
          </ThemedText>
        )}
        {program.id !== activeId && (
          <Button compact title={t('program.makeActive')} onPress={() => setActive(program.id)} />
        )}
        <Button
          compact
          variant="secondary"
          title={t('program.share')}
          onPress={() => router.push({ pathname: '/program/share/[id]', params: { id: program.id } })}
        />
      </Panel>

      <Section title={t('stitch.split')}>
        <View style={styles.days}>
          {regular.map((entry) => (
            <Chip key={entry.id} label={entry.title} selected={entry.id === day?.id} onPress={() => selectDay(entry.id)} />
          ))}
        </View>
        {day && (
          <Day key={day.id} programId={program.id} day={day} items={itemsOf(day)}
            canMoveUp={dayIndex > 0} canMoveDown={dayIndex < regular.length - 1} canDelete={regular.length > 1} />
        )}
        <Button compact variant="secondary" title={t('program.addDay')} onPress={() => {
          const added = mutate((ctx) =>
            addDay(ctx, program.id, t('programs.dayTitle', { number: regular.length + 1 }), 'regular'),
          );
          selectDay(added.id);
        }} />
      </Section>

      {block ? (
        <Day programId={program.id} day={block} items={itemsOf(block)} canDelete />
      ) : (
        <Button
          compact
          variant="secondary"
          title={t('program.addEverySession')}
          onPress={() =>
            mutate((ctx) => addDay(ctx, program.id, t('program.everySessionTitle'), 'every_session'))
          }
        />
      )}

      <View style={styles.actions}>
        <ConfirmButton
          compact
          title={t('program.delete')}
          onConfirm={() => {
            mutate((ctx) => deleteProgram(ctx, program.id));
            if (program.id === activeId) setActive(null);
            router.back();
          }}
        />
      </View>
    </Screen>
  );
}

function Day({
  programId,
  day,
  items,
  canMoveUp = false,
  canMoveDown = false,
  canDelete,
}: {
  programId: string;
  day: ProgramDayRow;
  items: ProgramItemRow[];
  canMoveUp?: boolean;
  canMoveDown?: boolean;
  canDelete: boolean;
}) {
  const { t } = useTranslation();
  const router = useRouter();
  const [title, setTitle] = useState(day.title);
  const isBlock = day.kind === 'every_session';
  const groups: { start: number; items: ProgramItemRow[] }[] = [];
  for (const [index, item] of items.entries()) {
    const previous = groups.at(-1);
    if (previous && item.superset_group !== null && previous.items[0]?.superset_group === item.superset_group) {
      previous.items.push(item);
    } else {
      groups.push({ start: index, items: [item] });
    }
  }

  const rename = (text: string) => {
    setTitle(text);
    if (text.trim()) mutate((ctx) => renameDay(ctx, day.id, text));
  };

  return (
    <ThemedView type="backgroundElement" style={styles.day}>
      <View style={styles.dayHeader}>
        <TextField
          label={t('program.dayTitleLabel')}
          value={title}
          onChangeText={rename}
          maxLength={80}
          style={[styles.field, styles.dayTitle]}
        />
        {!isBlock && (
          <>
            <IconButton
              icon="arrow-up"
              label={t('program.moveUp')}
              disabled={!canMoveUp}
              onPress={() => mutate((ctx) => moveDay(ctx, day.id, -1))}
            />
            <IconButton
              icon="arrow-down"
              label={t('program.moveDown')}
              disabled={!canMoveDown}
              onPress={() => mutate((ctx) => moveDay(ctx, day.id, 1))}
            />
          </>
        )}
      </View>
      {isBlock && (
        <ThemedText type="small" themeColor="textSecondary">
          {t('program.everySessionHint')}
        </ThemedText>
      )}

      {items.length === 0 ? (
        <ThemedText type="small" themeColor="textSecondary">
          {t('program.emptyDay')}
        </ThemedText>
      ) : (
        groups.map((group) => {
          const paired = group.items.length > 1;
          const rows = group.items.map((item, offset) => {
            const index = group.start + offset;
            return <Item key={item.id} item={item} number={index + 1} paired={paired}
              canMoveUp={index > 0} canMoveDown={index < items.length - 1} />;
          });
          return paired ? <SupersetBlock key={group.items[0]!.id}>{rows}</SupersetBlock> : rows[0];
        })
      )}

      <Button
        compact
        variant="secondary"
        title={t('program.addExercise')}
        onPress={() =>
          router.push({ pathname: '/exercise-picker', params: { programId, dayId: day.id } })
        }
      />
      {canDelete && (
        <ConfirmButton
          compact
          title={t('program.deleteDay')}
          onConfirm={() => mutate((ctx) => deleteDay(ctx, day.id))}
        />
      )}
    </ThemedView>
  );
}

function Item({
  item,
  number,
  paired,
  canMoveUp,
  canMoveDown,
}: {
  item: ProgramItemRow;
  number: number;
  paired: boolean;
  canMoveUp: boolean;
  canMoveDown: boolean;
}) {
  const { t } = useTranslation();
  const theme = useTheme();
  const locale = useLocale();
  const router = useRouter();
  const { exerciseById } = useCatalog();
  const gym = useGym();

  const exercise = exerciseById.get(item.exercise_id);
  const name = exercise?.translations[locale].name ?? t('program.unknownExercise');
  const unavailable = exercise && gym && !isAvailable(exercise, gym.equipment);
  const plan = [
    formatItemPlan(t, item, exercise),
    // Inside a superset there is no rest between exercises, only after the last one.
    item.rest_sec > 0 ? t('program.rest', { rest: formatDuration(t, item.rest_sec) }) : null,
  ]
    .filter(Boolean)
    .join(', ');

  return (
    <View
      style={[
        styles.item,
        { backgroundColor: paired ? theme.backgroundElement : theme.background },
        paired && [styles.pairedItem, { borderColor: `${theme.text}0A` }],
      ]}>
      <View style={paired && [styles.pairedNumber, { backgroundColor: theme.backgroundSelected }]}>
        <ThemedText type="smallBold" themeColor={paired ? 'textSecondary' : 'accent'}>{number}</ThemedText>
      </View>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={[name, plan].filter(Boolean).join(', ')}
        onPress={() => router.push({ pathname: '/program/item/[id]', params: { id: item.id } })}
        style={({ pressed }) => [styles.itemText, pressed && styles.pressed]}>
        <ThemedText type="smallBold" numberOfLines={2}>{name}</ThemedText>
        <ThemedText type="small" themeColor="textSecondary" style={styles.itemDetail} numberOfLines={2}>
          {plan}
        </ThemedText>
        {unavailable && (
          <ThemedText type="small" themeColor="danger" style={styles.itemDetail}>
            {t('program.unavailable')}
          </ThemedText>
        )}
      </Pressable>
      <IconButton
        icon="arrow-up"
        label={t('program.moveUp')}
        disabled={!canMoveUp}
        onPress={() => mutate((ctx) => moveItem(ctx, item.id, -1))}
      />
      <IconButton
        icon="arrow-down"
        label={t('program.moveDown')}
        disabled={!canMoveDown}
        onPress={() => mutate((ctx) => moveItem(ctx, item.id, 1))}
      />
    </View>
  );
}

function IconButton({
  icon,
  label,
  disabled,
  onPress,
}: {
  icon: 'arrow-up' | 'arrow-down';
  label: string;
  disabled: boolean;
  onPress: () => void;
}) {
  const theme = useTheme();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      disabled={disabled}
      onPress={onPress}
      style={({ pressed }) => [styles.iconButton, (pressed || disabled) && styles.disabled]}>
      <View style={[styles.iconSurface, { backgroundColor: theme.backgroundSelected }]}>
        <Ionicons name={icon} size={16} color={theme.text} aria-hidden />
      </View>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  content: { gap: Spacing.md },
  field: { minHeight: Layout.touchTarget, paddingHorizontal: Spacing.md, paddingVertical: Spacing.xs },
  days: { flexDirection: 'row', flexWrap: 'wrap', gap: Spacing.sm },
  day: {
    ...ContentLayout.card,
    padding: Spacing.md,
    gap: Spacing.sm,
  },
  dayHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.sm,
  },
  dayTitle: {
    flex: 1,
    minWidth: 0,
    paddingHorizontal: Spacing.sm,
    fontWeight: 600,
  },
  item: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.xs,
    minHeight: Layout.touchTarget,
    paddingHorizontal: Spacing.sm,
    borderRadius: Radius.control,
  },
  pairedItem: { borderRadius: Radius.exerciseCard, borderWidth: 1 },
  pairedNumber: { width: Spacing.xxxl, height: Spacing.xxxl, borderRadius: Radius.card,
    alignItems: 'center', justifyContent: 'center' },
  itemDetail: Typography.caption,
  itemText: {
    flex: 1,
    minWidth: Layout.touchTarget,
    minHeight: Layout.touchTarget,
    justifyContent: 'center',
  },
  pressed: {
    opacity: 0.5,
  },
  iconButton: {
    width: Layout.touchTarget,
    height: Layout.touchTarget,
    alignItems: 'center',
    justifyContent: 'center',
  },
  iconSurface: {
    width: Spacing.xxxl,
    height: Spacing.xxxl,
    borderRadius: Radius.control,
    alignItems: 'center',
    justifyContent: 'center',
  },
  disabled: {
    opacity: 0.3,
  },
  actions: {
    gap: Spacing.sm,
  },
});

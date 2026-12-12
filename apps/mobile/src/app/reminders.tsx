import { useTranslation } from 'react-i18next';

import { ReminderSettings } from '@/components/settings';
import { ThemedText } from '@/components/themed-text';
import { CardLabel, Panel, Screen } from '@/components/ui';
import { listWeights } from '@/data/body';
import { finishedWorkoutTimes } from '@/data/history';
import { useLocale } from '@/hooks/use-locale';
import { toLocalDate } from '@/lib/format';
import { useLocal } from '@/lib/local';
import { usePreferences } from '@/lib/preferences';
import { planReminders } from '@/lib/reminder-plan';
import { useWeeklyGoal } from '@/lib/weekly-goal';

export default function RemindersScreen() {
  const { t } = useTranslation();
  const locale = useLocale();
  const reminders = usePreferences((state) => state.reminders);
  const weightCheckInSkippedOn = usePreferences((state) => state.weightCheckInSkippedOn);
  const weeklyGoal = useWeeklyGoal();
  const starts = useLocal(finishedWorkoutTimes);
  const weights = useLocal(listWeights);
  const now = new Date();
  const next = planReminders(reminders, {
    now,
    weeklyGoal,
    weightCheckInSkippedOn,
    workouts: starts.map((start) => new Date(start)),
    weightToday: weights.some(({ date }) => date === toLocalDate(now)),
  }).slice(0, 3);
  const format = new Intl.DateTimeFormat(locale, { weekday: 'short', hour: 'numeric', minute: '2-digit' });

  return (
    <Screen>
      <Panel title={t('stitch.nextReminders')}>
        {next.length > 0 ? next.map(({ kind, at }) => (
          <CardLabel key={`${kind}-${at.getTime()}`} icon="notifications-outline"
            title={`${t(`reminders.${kind}`)} · ${format.format(at)}`} />
        )) : <ThemedText themeColor="textSecondary">{t('stitch.noReminders')}</ThemedText>}
      </Panel>
      <ReminderSettings />
    </Screen>
  );
}

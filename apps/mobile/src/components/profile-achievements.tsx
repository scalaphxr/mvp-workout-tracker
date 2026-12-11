import type { AchievementId } from '@mvp/domain';
import { useQuery } from '@tanstack/react-query';
import { useIsFocused } from 'expo-router';
import { Fragment, useEffect } from 'react';
import { useTranslation } from 'react-i18next';

import { foodStreakForAward, scopedFoodAchievementCounters } from '@/lib/achievement-eligibility';
import { persistNewAchievements, readEarnedAchievements } from '@/lib/achievement-storage';
import { nutritionAccount, type Session, useAuthStore } from '@/lib/auth-store';
import { foodApi } from '@/lib/food-api';
import { readFoodEntries } from '@/lib/food-log';
import { toLocalDate } from '@/lib/format';
import { mutate, useLocal } from '@/lib/local';
import { calendarDayIndex, dateFromCalendarDay } from '@/lib/week';

import { ProfileDivider, ProfileRow, ProfileSection } from './profile-layout';

const badges = [
  { id: 'first-workout', icon: 'barbell-outline' },
  { id: 'ten-workouts', icon: 'medal-outline' },
  { id: 'food-streak-7', icon: 'restaurant-outline' },
] as const;

function awardScope(session: Session | null) {
  return session === null ? null : nutritionAccount(session) ?? undefined;
}

export function ProfileAchievements() {
  const scope = useAuthStore((state) => awardScope(state.session));
  return scope === undefined ? <AchievementBadges earned={[]} /> : <ScopedAchievements scope={scope} />;
}

function ScopedAchievements({ scope }: { scope: string | null }) {
  const focused = useIsFocused();
  const today = calendarDayIndex(new Date());
  const dayKey = (day: number) => toLocalDate(dateFromCalendarDay(day));
  const localStreak = useLocal(() => scope === null
    ? foodStreakForAward(today, (day) => readFoodEntries(dayKey(day)).length > 0) : undefined, [scope, today]);
  const remoteStreak = useQuery({
    queryKey: ['food-diary', scope, 'achievement-streak', today],
    enabled: focused && scope !== null,
    queryFn: async ({ signal }) => {
      if (scope === null) return undefined;
      const history = await foodApi.history(dayKey(today - 7), dayKey(today), scope, signal);
      return foodStreakForAward(today, (day) => Object.hasOwn(history.days, dayKey(day)));
    },
  });
  const streak = scope === null ? localStreak : remoteStreak.data;
  const earned = useLocal(() => readEarnedAchievements(scope), [scope]);

  useEffect(() => {
    if (!focused) return;
    const counters = scopedFoodAchievementCounters(scope, awardScope(useAuthStore.getState().session), streak);
    if (counters && persistNewAchievements(scope, counters).length > 0) mutate(() => {});
  }, [focused, scope, streak]);

  return <AchievementBadges earned={earned} />;
}

function AchievementBadges({ earned }: { earned: readonly AchievementId[] }) {
  const { t } = useTranslation();
  return (
    <ProfileSection title={t('achievements.title')} icon="trophy-outline">
      {badges.map(({ id, icon }, index) => {
        const unlocked = earned.includes(id);
        const status = t(unlocked ? 'achievements.earned' : 'achievements.locked');
        return (
          <Fragment key={id}>
            {index > 0 && <ProfileDivider />}
            <ProfileRow
              icon={unlocked ? icon : 'lock-closed-outline'}
              title={t(`achievements.badges.${id}.title`)}
              subtitle={`${t(`achievements.badges.${id}.requirement`)} · ${status}`}
            />
          </Fragment>
        );
      })}
    </ProfileSection>
  );
}

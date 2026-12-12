import { useLocalSearchParams, useRouter } from 'expo-router';
import { useTranslation } from 'react-i18next';
import { StyleSheet } from 'react-native';

import { EntranceView } from '@/components/entrance';
import { ExerciseBrowser } from '@/components/exercise-browser';
import { ScreenGlow } from '@/components/gradients';
import { HeaderTabs } from '@/components/header-strip';
import { ProgramsPanel } from '@/components/programs-panel';
import { ScreenHeader } from '@/components/screen-header';
import { ScrollEdge } from '@/components/scroll-edge';
import { ScreenScroll } from '@/components/ui';
import { useTheme } from '@/hooks/use-theme';

type Section = 'exercises' | 'programs';

export default function LibraryScreen() {
  const { t } = useTranslation();
  const router = useRouter();
  const theme = useTheme();
  const { section } = useLocalSearchParams<{ section?: Section }>();
  const current = section === 'programs' ? 'programs' : 'exercises';

  return (
    <EntranceView screen instant style={[styles.fill, { backgroundColor: theme.background }]}>
      <ScreenGlow />
      <ScreenHeader title={t('stitch.libraryTab')} tab>
        <HeaderTabs<Section>
          options={[
            { value: 'exercises', label: t('tabs.exercises') },
            { value: 'programs', label: t('tabs.programs') },
          ]}
          value={current}
          onChange={(value) => {
            if (value !== current) router.setParams({ section: value });
          }}
        />
      </ScreenHeader>
      {current === 'programs' ? (
        <ScrollEdge>
          <ScreenScroll tab><ProgramsPanel /></ScreenScroll>
        </ScrollEdge>
      ) : (
        <ExerciseBrowser
          library
          onSelect={(exercise) => router.push({ pathname: '/exercise/[id]', params: { id: exercise.id } })}
        />
      )}
    </EntranceView>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
});

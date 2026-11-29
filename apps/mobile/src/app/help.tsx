import { useRouter } from 'expo-router';
import { useTranslation } from 'react-i18next';

import { ThemedText } from '@/components/themed-text';
import { LinkRow, Panel, Screen } from '@/components/ui';

const TOPICS = ['workout', 'program', 'sync'] as const;

export default function HelpScreen() {
  const { t } = useTranslation();
  const router = useRouter();

  return (
    <Screen>
      {TOPICS.map((topic) => (
        <Panel key={topic} title={t(`help.${topic}.title`)}>
          <ThemedText themeColor="textSecondary">{t(`help.${topic}.text`)}</ThemedText>
        </Panel>
      ))}
      <Panel>
        <LinkRow icon="mail-outline" title={t('support.title')} onPress={() => router.navigate('/support')} />
      </Panel>
    </Screen>
  );
}

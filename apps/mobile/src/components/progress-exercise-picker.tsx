import { AppIcon as Ionicons } from '@/components/app-icon';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { FlatList, Modal, Pressable, StyleSheet, View } from 'react-native';
import { useReducedMotion } from 'react-native-reanimated';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';

import { ScreenGlow } from '@/components/gradients';
import { ScreenHeader } from '@/components/screen-header';
import { ContentLayout, Layout, Spacing } from '@/constants/theme';
import { useLocale } from '@/hooks/use-locale';
import { useTheme } from '@/hooks/use-theme';

import { ThemedText } from './themed-text';
import { TextField } from './ui';

export function ProgressExercisePicker({
  visible,
  options,
  selected,
  onSelect,
  onClose,
}: {
  visible: boolean;
  options: readonly { id: string; name: string }[];
  selected: string | null;
  onSelect: (id: string) => void;
  onClose: () => void;
}) {
  const { t } = useTranslation();
  const theme = useTheme();
  const locale = useLocale();
  const insets = useSafeAreaInsets();
  const reduceMotion = useReducedMotion();
  const [query, setQuery] = useState('');
  const needle = query.trim().toLocaleLowerCase(locale);
  const matches = options.filter(({ name }) => name.toLocaleLowerCase(locale).includes(needle));
  const close = () => {
    setQuery('');
    onClose();
  };

  return (
    <Modal
      visible={visible}
      animationType={reduceMotion ? 'none' : 'slide'}
      presentationStyle="pageSheet"
      allowSwipeDismissal
      onRequestClose={close}>
      <SafeAreaView edges={['top', 'bottom']} style={[styles.fill, { backgroundColor: theme.background }]}>
        <ScreenGlow />
        <ScreenHeader title={t('progress.chooseExercise')} safeTop={false} trailing={(
          <Pressable accessibilityRole="button" accessibilityLabel={t('summary.close')} onPress={close}
            style={({ pressed }) => [styles.close, pressed && styles.pressed]}>
            <Ionicons name="close" size={24} color={theme.text} />
          </Pressable>
        )} />
        <View style={[styles.fill, { marginLeft: insets.left, marginRight: insets.right }]}>
          <View style={styles.content}>
            <TextField label={t('progress.searchExercise')} placeholder={t('progress.searchExercise')} value={query}
              onChangeText={setQuery} autoCorrect={false} returnKeyType="search" />
            <FlatList
              data={matches}
              keyExtractor={({ id }) => id}
              keyboardShouldPersistTaps="handled"
              ListEmptyComponent={<ThemedText themeColor="textSecondary">{t('progress.noExerciseMatches')}</ThemedText>}
              renderItem={({ item }) => (
                <Pressable accessibilityRole="button" accessibilityState={{ selected: item.id === selected }}
                  onPress={() => {
                    onSelect(item.id);
                    close();
                  }}
                  style={({ pressed }) => [
                    styles.row,
                    { borderBottomColor: theme.separator },
                    pressed && styles.pressed,
                  ]}>
                  <ThemedText style={styles.fill}>{item.name}</ThemedText>
                  {item.id === selected && <Ionicons name="checkmark" size={20} color={theme.accent} />}
                </Pressable>
              )}
            />
          </View>
        </View>
      </SafeAreaView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  content: {
    flex: 1,
    ...ContentLayout.screen,
  },
  close: { width: Layout.touchTarget, height: Layout.touchTarget, alignItems: 'center', justifyContent: 'center' },
  pressed: { opacity: 0.65 },
  row: {
    borderBottomWidth: StyleSheet.hairlineWidth,
    minHeight: 52,
    paddingVertical: Spacing.sm,
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.sm,
  },
});

import Ionicons from '@expo/vector-icons/Ionicons';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { FlatList, Modal, Pressable, StyleSheet, View } from 'react-native';
import { useReducedMotion } from 'react-native-reanimated';
import { SafeAreaView } from 'react-native-safe-area-context';

import { ScreenGlow } from '@/components/gradients';
import { MaxContentWidth, Spacing } from '@/constants/theme';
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
      <SafeAreaView style={[styles.fill, { backgroundColor: theme.background }]}>
        <ScreenGlow />
        <View style={styles.content}>
          <View style={styles.header}>
            <ThemedText type="section" style={styles.fill} accessibilityRole="header">
              {t('progress.chooseExercise')}
            </ThemedText>
            <Pressable accessibilityRole="button" accessibilityLabel={t('summary.close')} onPress={close}
              style={styles.close}>
              <Ionicons name="close" size={24} color={theme.text} />
            </Pressable>
          </View>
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
                  pressed && { opacity: 0.65 },
                ]}>
                <ThemedText style={styles.fill}>{item.name}</ThemedText>
                {item.id === selected && <Ionicons name="checkmark" size={20} color={theme.accent} />}
              </Pressable>
            )}
          />
        </View>
      </SafeAreaView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  content: {
    flex: 1,
    width: '100%',
    maxWidth: MaxContentWidth,
    alignSelf: 'center',
    padding: Spacing.three,
    gap: Spacing.three,
  },
  header: { flexDirection: 'row', alignItems: 'center' },
  close: { width: 48, height: 48, alignItems: 'center', justifyContent: 'center' },
  row: {
    borderBottomWidth: StyleSheet.hairlineWidth,
    minHeight: 52,
    paddingVertical: Spacing.two,
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.two,
  },
});

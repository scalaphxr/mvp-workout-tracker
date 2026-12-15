import { Image, type ImageSourcePropType, StyleSheet, View } from 'react-native';

import { Layout, MaxContentWidth, Spacing, Typography } from '@/constants/theme';

import { ThemedText } from './themed-text';
import { ThemedView } from './themed-view';

/** A screen that has nothing to show yet, with an optional illustration. */
export function EmptyState({
  title,
  text,
  picture,
}: {
  title: string;
  text: string;
  picture?: ImageSourcePropType;
}) {
  return (
    <ThemedView style={styles.container}>
      {picture && <Image source={picture} style={styles.picture} accessibilityIgnoresInvertColors accessible={false} />}
      <EmptyStateMessage title={title} text={text} />
    </ThemedView>
  );
}

/** Shared hierarchy for a full-page empty state and an inline note. */
export function EmptyStateMessage({ title, text }: { title?: string; text: string }) {
  return (
    <View style={styles.message}>
      {title ? <ThemedText type="section" accessibilityRole="header" style={styles.title}>{title}</ThemedText> : null}
      <ThemedText themeColor="textSecondary" style={styles.text}>{text}</ThemedText>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    padding: Layout.gutter,
    gap: Spacing.sm,
  },
  picture: {
    width: 128,
    height: 128,
    marginBottom: Spacing.sm,
  },
  message: {
    width: '100%',
    maxWidth: MaxContentWidth / 2,
    alignItems: 'center',
    gap: Spacing.xs,
  },
  title: {
    ...Typography.subheading,
    textAlign: 'center',
  },
  text: { textAlign: 'center' },
});

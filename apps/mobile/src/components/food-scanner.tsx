import { useEffect, useState } from 'react';
import { Platform, StyleSheet, Vibration, View } from 'react-native';
import Animated, { cancelAnimation, useAnimatedStyle, useReducedMotion, useSharedValue, withRepeat, withTiming } from 'react-native-reanimated';

import { Layout, Radius, Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import { normalizeBarcode, type BarcodeFormat } from '@/lib/barcode';
import type { FoodCopy } from '@/lib/food-copy';
import { nativeTiming } from '@/lib/motion';

import { Button } from './button';
import { ScannerCamera } from './scanner-camera';
import { ThemedText } from './themed-text';
import { Panel, TextField } from './ui';

export function FoodScanner({ labels, busy, lookupError, onCode, onRetry, onManual }: {
  labels: FoodCopy; busy: boolean; lookupError: string | null;
  onCode(code: string): void; onRetry(): void; onManual(): void;
}) {
  const theme = useTheme();
  const [raw, setRaw] = useState('');
  const [cameraError, setCameraError] = useState('');
  const [codeError, setCodeError] = useState(false);
  const [ready, setReady] = useState(false);
  const line = useSharedValue(0);
  const reduced = useReducedMotion();
  const [frameHeight, setFrameHeight] = useState(0);
  const scanLine = useAnimatedStyle(() => ({ transform: [{ translateY: line.get() }] }));

  useEffect(() => {
    if (ready && !cameraError && !reduced && frameHeight > 0) {
      line.set(withRepeat(withTiming(frameHeight - Spacing.xs, nativeTiming), -1, true));
    }
    return () => cancelAnimation(line);
  }, [ready, reduced, cameraError, line, frameHeight]);

  function submit(value: string, format?: BarcodeFormat, scanned = false) {
    if (busy || lookupError) return;
    const code = normalizeBarcode(value, format);
    setCodeError(!code);
    if (!code) return;
    if (scanned) {
      if (Platform.OS === 'web') navigator.vibrate?.(50);
      else Vibration.vibrate(50);
    }
    onCode(code);
  }

  return (
    <Panel>
      <ThemedText themeColor="textSecondary">{labels.scanHint}</ThemedText>
      <View style={[styles.preview, { backgroundColor: theme.backgroundSelected }]}
        onLayout={({ nativeEvent }) => setFrameHeight(nativeEvent.layout.height)}>
        <ScannerCamera labels={labels} enabled={!busy && !lookupError && !cameraError} onError={setCameraError}
          onReady={() => { setCameraError(''); setReady(true); }} onResult={(value, format) => submit(value, format, true)} />
        {ready && !cameraError && <Animated.View pointerEvents="none" style={[styles.line, { backgroundColor: theme.bright }, scanLine]} />}
      </View>
      {!!cameraError && <ThemedText accessibilityRole="alert" themeColor="textSecondary">{cameraError}</ThemedText>}
      <TextField key={cameraError ? 'manual' : 'scanner'} autoFocus={!!cameraError} label={labels.barcode}
        value={raw} onChangeText={(value) => { setRaw(value); setCodeError(false); }} maxLength={4096}
        autoCapitalize="none" autoCorrect={false} onSubmitEditing={() => submit(raw)} />
      {codeError && <ThemedText accessibilityRole="alert" themeColor="danger">{labels.badCode}</ThemedText>}
      {lookupError && <ThemedText accessibilityRole="alert" themeColor="danger">{lookupError}</ThemedText>}
      {lookupError ? <Button title={labels.retry} onPress={onRetry} />
        : <Button title={labels.scanSubmit} loading={busy} disabled={!raw.trim()} onPress={() => submit(raw)} />}
      <Button variant="secondary" title={labels.scanManual} onPress={onManual} />
    </Panel>
  );
}

const styles = StyleSheet.create({
  preview: {
    width: '100%', maxWidth: 480, aspectRatio: 4 / 3, alignSelf: 'center',
    overflow: 'hidden', borderRadius: Radius.card, minHeight: Layout.touchTarget,
  },
  line: { position: 'absolute', left: 0, right: 0, top: 0, height: Spacing.xs },
});

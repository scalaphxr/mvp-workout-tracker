import { MAX_FOOD_MEDIA_BYTES, type FoodRecognitionRequest, type FoodRecognitionResponse } from '@mvp/schemas';
import { useQuery } from '@tanstack/react-query';
import { AudioModule, type RecordingOptions, RecordingPresets, setAudioModeAsync, useAudioRecorder } from 'expo-audio';
import { File } from 'expo-file-system';
import * as ImagePicker from 'expo-image-picker';
import { getNetworkStateAsync } from 'expo-network';
import { useFocusEffect, useRouter } from 'expo-router';
import { useCallback, useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Platform, StyleSheet, View } from 'react-native';

import { Spacing } from '@/constants/theme';
import { useLocale } from '@/hooks/use-locale';
import { api, ApiRequestError } from '@/lib/api';
import { nutritionAccount, useAuthStore } from '@/lib/auth-store';
import { capturePermissionDenied, recognitionOutcome } from '@/lib/food-capture';

import { Button } from './button';
import { ThemedText } from './themed-text';

type Mode = FoodRecognitionRequest['mode'];
type Media = Omit<Extract<FoodRecognitionRequest, { mode: 'photo' }>, 'locale'>
  | Omit<Extract<FoodRecognitionRequest, { mode: 'voice' }>, 'locale'>;

function discardAudio(uri: string) {
  try {
    if (Platform.OS === 'web') {
      if (uri.startsWith('blob:')) URL.revokeObjectURL(uri);
    } else {
      const file = new File(uri);
      if (file.exists) file.delete();
    }
  } catch {
    // A cache file can already have been cleared by the system.
  }
}

async function readVoiceFile(uri: string): Promise<Extract<Media, { mode: 'voice' }>> {
  if (Platform.OS !== 'web') {
    const file = new File(uri);
    try {
      if (file.size > MAX_FOOD_MEDIA_BYTES) throw new ApiRequestError('food_media_size', 'Audio is too large');
      return { mode: 'voice', format: 'm4a', data: await file.base64() };
    } finally {
      discardAudio(uri);
    }
  }
  try {
    const blob = await (await fetch(uri)).blob();
    if (blob.size > MAX_FOOD_MEDIA_BYTES) throw new ApiRequestError('food_media_size', 'Audio is too large');
    const format = blob.type.includes('mp4') ? 'm4a' : blob.type.includes('ogg') ? 'ogg'
      : blob.type.includes('wav') ? 'wav' : 'webm';
    const data = await new Promise<string>((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result).split(',')[1] ?? '');
      reader.onerror = () => reject(reader.error);
      reader.readAsDataURL(blob);
    });
    return { mode: 'voice', format, data };
  } finally {
    discardAudio(uri);
  }
}

const errorLabels = {
  unauthorized: 'food.aiSignIn',
  food_ai_unavailable: 'food.aiUnavailable',
  food_ai_failed: 'food.aiFailed',
  food_media_size: 'food.mediaTooLarge',
  rate_limited: 'food.rateLimited',
  network: 'food.networkError',
  camera_permission: 'food.cameraPermission',
  gallery_permission: 'food.galleryPermission',
  validation_error: 'food.captureFailed',
} as const;
type MediaError = typeof errorLabels[keyof typeof errorLabels] | 'food.nothingRecognized' | 'food.microphonePermission';

export function FoodMedia({ mode, onRecognized }: {
  mode: Mode;
  onRecognized: (result: FoodRecognitionResponse) => void;
}) {
  const { t } = useTranslation();
  const locale = useLocale();
  const router = useRouter();
  const account = useAuthStore((state) => nutritionAccount(state.session));
  const signedIn = !!account;
  const service = useQuery({
    queryKey: ['food-recognition'],
    queryFn: api.foodRecognitionStatus,
    retry: false,
  });
  const [error, setError] = useState<MediaError | ''>('');
  const [working, setWorking] = useState(false);
  const [focused, setFocused] = useState(false);
  const active = useRef(false);
  const request = useRef<AbortController | null>(null);

  useFocusEffect(useCallback(() => {
    active.current = true;
    setFocused(true);
    setWorking(false);
    return () => {
      active.current = false;
      setFocused(false);
      request.current?.abort();
      request.current = null;
    };
  }, []));

  async function run(read: () => Promise<Media | null>) {
    if (request.current || !account || !active.current) return;
    const controller = new AbortController();
    request.current = controller;
    let timer: ReturnType<typeof setTimeout> | undefined;
    setError('');
    setWorking(true);
    try {
      const media = await read();
      if (!media) return;
      if (media.data.length > 4 * Math.ceil(MAX_FOOD_MEDIA_BYTES / 3)) {
        throw new ApiRequestError('food_media_size', 'Media is too large');
      }
      if (controller.signal.aborted) return;
      const network = await getNetworkStateAsync().catch(() => undefined);
      if (controller.signal.aborted) return;
      if (network?.isConnected === false || network?.isInternetReachable === false) {
        throw new ApiRequestError('network', 'Device is offline');
      }
      timer = setTimeout(() => {
        controller.abort();
        if (request.current === controller) setError('food.aiFailed');
      }, 65_000);
      const result = await api.recognizeFood({ ...media, locale }, controller.signal, account);
      const outcome = recognitionOutcome(result, controller.signal,
        request.current === controller && active.current && account === nutritionAccount(useAuthStore.getState().session));
      if (outcome === 'review') onRecognized(result);
      if (outcome === 'empty') setError('food.nothingRecognized');
    } catch (failure) {
      if (!controller.signal.aborted && request.current === controller) setError(failure instanceof ApiRequestError
        ? errorLabels[failure.code as keyof typeof errorLabels] ?? 'food.captureFailed'
        : 'food.captureFailed');
    } finally {
      if (timer) clearTimeout(timer);
      if (request.current === controller) {
        request.current = null;
        setWorking(false);
      }
    }
  }

  function photo(camera: boolean) {
    return run(async () => {
      if (camera && Platform.OS !== 'web') {
        const permission = await ImagePicker.requestCameraPermissionsAsync();
        if (!permission.granted) throw new ApiRequestError('camera_permission', 'Camera permission denied');
      }
      const options: ImagePicker.ImagePickerOptions = { mediaTypes: ['images'], base64: true, quality: 0.45, exif: false };
      const result = await (camera ? ImagePicker.launchCameraAsync(options) : ImagePicker.launchImageLibraryAsync(options))
        .catch((error: unknown) => {
          if (capturePermissionDenied(error)) {
            throw new ApiRequestError(camera ? 'camera_permission' : 'gallery_permission', 'Photo access denied');
          }
          throw error;
        });
      if (result.canceled) return null;
      const data = result.assets[0]?.base64;
      if (!data) throw new ApiRequestError('capture', 'food.captureFailed');
      return { mode: 'photo', data };
    });
  }

  if (service.isPending) return <ThemedText>{t('food.checking')}</ThemedText>;
  if (service.isError) return (
    <View style={styles.stack}>
      <ThemedText themeColor="danger">{t('food.networkError')}</ThemedText>
      <Button title={t('food.retry')} variant="secondary" onPress={() => void service.refetch()} />
    </View>
  );
  if (!service.data.available) return <ThemedText themeColor="textSecondary">{t('food.aiUnavailable')}</ThemedText>;
  if (!signedIn) return (
    <View style={styles.stack}>
      <ThemedText>{t('food.aiSignIn')}</ThemedText>
      <Button title={t('food.signIn')} onPress={() => router.push('/sign-in')} />
    </View>
  );

  return (
    <View style={styles.stack}>
      <ThemedText type="small" themeColor="textSecondary">{t('food.mediaHint')}</ThemedText>
      {mode === 'photo' ? (
        <>
          <Button title={t('food.camera')} disabled={working} onPress={() => void photo(true)} />
          <Button title={t('food.gallery')} variant="secondary" disabled={working} onPress={() => void photo(false)} />
        </>
      ) : focused && <VoiceRecorder disabled={working} onError={setError}
        onDone={(uri) => active.current ? run(() => readVoiceFile(uri)) : Promise.resolve(discardAudio(uri))} />}
      {working && <ThemedText accessibilityLiveRegion="polite">{t('food.recognizing')}</ThemedText>}
      {error !== '' && <ThemedText accessibilityRole="alert" themeColor="danger">{t(error)}</ThemedText>}
    </View>
  );
}

function VoiceRecorder({ disabled, onError, onDone }: {
  disabled: boolean;
  onError: (error: MediaError | '') => void;
  onDone: (uri: string) => Promise<void>;
}) {
  const { t } = useTranslation();
  const [options] = useState<RecordingOptions>(() => {
    const mimeType = Platform.OS === 'web' && typeof MediaRecorder !== 'undefined'
      ? ['audio/webm', 'audio/mp4', 'audio/ogg'].find((type) => MediaRecorder.isTypeSupported(type))
      : undefined;
    return {
      ...RecordingPresets.HIGH_QUALITY,
      numberOfChannels: 1,
      ...(mimeType && { web: { ...RecordingPresets.HIGH_QUALITY.web, mimeType } }),
    };
  });
  const recorder = useAudioRecorder(options);
  const [recording, setRecording] = useState(false);
  const transitioning = useRef(false);
  const timeout = useRef<ReturnType<typeof setTimeout> | null>(null);
  const mounted = useRef(false);

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      if (!timeout.current) return;
      clearTimeout(timeout.current);
      void recorder.stop().then(() => {
        if (recorder.uri) discardAudio(recorder.uri);
      }).catch(() => {}).finally(() => {
        void setAudioModeAsync({ allowsRecording: false }).catch(() => {});
      });
    };
  }, [recorder]);

  async function stop() {
    if (transitioning.current) return;
    transitioning.current = true;
    if (timeout.current) clearTimeout(timeout.current);
    timeout.current = null;
    try {
      await recorder.stop();
      const uri = recorder.uri;
      await setAudioModeAsync({ allowsRecording: false });
      if (!mounted.current) {
        if (uri) discardAudio(uri);
        return;
      }
      setRecording(false);
      if (uri) await onDone(uri);
      else onError('food.captureFailed');
    } catch {
      setRecording(false);
      onError('food.captureFailed');
    } finally {
      transitioning.current = false;
    }
  }

  async function start() {
    if (transitioning.current) return;
    transitioning.current = true;
    onError('');
    try {
      const permission = await AudioModule.requestRecordingPermissionsAsync();
      if (!mounted.current) return;
      if (!permission.granted) {
        onError('food.microphonePermission');
        return;
      }
      await setAudioModeAsync({ allowsRecording: true, playsInSilentMode: true });
      await recorder.prepareToRecordAsync();
      if (!mounted.current) {
        await recorder.stop().catch(() => {});
        if (recorder.uri) discardAudio(recorder.uri);
        await setAudioModeAsync({ allowsRecording: false }).catch(() => {});
        return;
      }
      recorder.record();
      setRecording(true);
      timeout.current = setTimeout(() => void stop(), 25_000);
    } catch (error) {
      await setAudioModeAsync({ allowsRecording: false }).catch(() => {});
      if (mounted.current) onError(capturePermissionDenied(error) ? 'food.microphonePermission' : 'food.captureFailed');
    } finally {
      transitioning.current = false;
    }
  }

  return (
    <Button
      title={t(recording ? 'food.stopVoice' : 'food.startVoice')}
      disabled={disabled}
      onPress={() => void (recording ? stop() : start())}
    />
  );
}

const styles = StyleSheet.create({
  stack: { gap: Spacing.sm },
});

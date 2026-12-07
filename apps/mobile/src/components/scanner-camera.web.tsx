import { BarcodeDetector as WasmDetector } from 'barcode-detector/ponyfill';
import { useEffect, useEffectEvent, useRef, useState } from 'react';
import { StyleSheet, View } from 'react-native';

import { barcodeFormats, type BarcodeFormat } from '@/lib/barcode';
import { Spacing } from '@/constants/theme';

import { Button } from './button';
import type { ScannerCameraProps } from './scanner-camera.types';

type Detector = Pick<WasmDetector, 'detect'>;
type TorchCapabilities = MediaTrackCapabilities & { torch?: boolean };
type TorchConstraint = MediaTrackConstraintSet & { torch?: boolean };

async function createDetector(): Promise<Detector> {
  const NativeDetector = (globalThis as typeof globalThis & { BarcodeDetector?: typeof WasmDetector }).BarcodeDetector;
  if (NativeDetector) {
    try {
      const nativeFormats = await NativeDetector.getSupportedFormats();
      if (barcodeFormats.every((format) => nativeFormats.includes(format))) {
        return new NativeDetector({ formats: [...barcodeFormats] });
      }
    } catch {
      // Browsers can expose the constructor without a working detector.
    }
  }
  return new WasmDetector({ formats: [...barcodeFormats] });
}

export function ScannerCamera({ labels, enabled, onResult, onError, onReady }: ScannerCameraProps) {
  const video = useRef<HTMLVideoElement>(null);
  const camera = useRef<MediaStreamTrack | null>(null);
  const [canToggleTorch, setCanToggleTorch] = useState(false);
  const [torch, setTorch] = useState(false);
  const ready = useEffectEvent(onReady);
  const report = useEffectEvent(onError);
  const recognize = useEffectEvent((value: string, format?: BarcodeFormat) => {
    if (enabled) onResult(value, format);
  });

  useEffect(() => {
    if (!window.isSecureContext || !navigator.mediaDevices?.getUserMedia) {
      report(labels.secureCamera);
      return;
    }
    let active = true;
    let stream: MediaStream | undefined;
    let frame = 0;
    let lastFrame = 0;

    async function start() {
      try {
        stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: 'environment' } }, audio: false });
        if (!active || !video.current) {
          stream.getTracks().forEach((track) => track.stop());
          return;
        }
        const input = video.current;
        camera.current = stream.getVideoTracks()[0] ?? null;
        const capabilities = camera.current?.getCapabilities?.() as TorchCapabilities | undefined;
        setCanToggleTorch(!!capabilities?.torch);
        input.srcObject = stream;
        await input.play();
        if (!active) return;
        ready();
        const detector = await createDetector();
        async function scan(now: number) {
          if (!active) return;
          if (input.readyState >= HTMLMediaElement.HAVE_CURRENT_DATA && now - lastFrame >= 100) {
            lastFrame = now;
            try {
              const codes = await detector.detect(input);
              if (active) {
                for (const code of codes) recognize(code.rawValue, code.format as BarcodeFormat);
              }
            } catch {
              if (active) report(labels.noCamera);
              stream?.getTracks().forEach((track) => track.stop());
              return;
            }
          }
          if (active) frame = requestAnimationFrame(scan);
        }
        frame = requestAnimationFrame(scan);
      } catch (error) {
        if (active) report(error instanceof DOMException && ['NotFoundError', 'DevicesNotFoundError'].includes(error.name)
          ? labels.noCamera : labels.deniedCamera);
        stream?.getTracks().forEach((track) => track.stop());
      }
    }
    void start();
    return () => {
      active = false;
      camera.current = null;
      cancelAnimationFrame(frame);
      stream?.getTracks().forEach((track) => track.stop());
    };
  }, [labels]);

  async function toggleTorch() {
    try {
      await camera.current?.applyConstraints({ advanced: [{ torch: !torch } as TorchConstraint] });
      setTorch(!torch);
    } catch {
      setCanToggleTorch(false);
    }
  }

  return (
    <>
      <video ref={video} muted playsInline style={videoStyle} aria-hidden />
      {canToggleTorch && <View style={styles.torch}>
        <Button compact title={labels.torch} onPress={() => void toggleTorch()} />
      </View>}
    </>
  );
}

const videoStyle = { position: 'absolute', inset: 0, width: '100%', height: '100%', objectFit: 'cover' } as const;
const styles = StyleSheet.create({ torch: { position: 'absolute', right: Spacing.sm, bottom: Spacing.sm, zIndex: 1 } });

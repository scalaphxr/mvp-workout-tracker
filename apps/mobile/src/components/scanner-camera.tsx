import { CameraView, useCameraPermissions } from 'expo-camera';
import { useEffect, useRef } from 'react';
import { StyleSheet } from 'react-native';

import { Button } from './button';
import { expoBarcodeTypes, readExpoBarcode, type ScannerCameraProps } from './scanner-camera.types';

export function ScannerCamera({ labels, enabled, onResult, onError, onReady }: ScannerCameraProps) {
  const [permission, request] = useCameraPermissions();
  const asked = useRef(false);

  useEffect(() => {
    if (permission?.status === 'undetermined' && !asked.current) {
      asked.current = true;
      void request().catch(() => onError(labels.deniedCamera));
    } else if (permission?.status === 'denied') {
      onError(labels.deniedCamera);
    }
  }, [permission, request, onError, labels]);

  if (!permission?.granted) {
    return permission?.canAskAgain && permission.status === 'denied'
      ? <Button title={labels.startCamera} onPress={() => void request().catch(() => onError(labels.deniedCamera))} />
      : null;
  }
  return <CameraView facing="back" style={StyleSheet.absoluteFill}
    barcodeScannerSettings={{ barcodeTypes: expoBarcodeTypes }}
    onCameraReady={onReady} onMountError={() => onError(labels.noCamera)}
    onBarcodeScanned={enabled ? (event) => {
      const code = readExpoBarcode(event);
      if (code) onResult(code.value, code.format);
    } : undefined} />;
}

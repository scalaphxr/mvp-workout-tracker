import type { BarcodeScanningResult, BarcodeType } from 'expo-camera';

import type { BarcodeFormat } from '@/lib/barcode';
import type { FoodCopy } from '@/lib/food-copy';

export interface ScannerCameraProps {
  labels: FoodCopy;
  enabled: boolean;
  onResult(value: string, format?: BarcodeFormat): void;
  onError(message: string): void;
  onReady(): void;
}

const expoFormats: Partial<Record<BarcodeType, BarcodeFormat>> = {
  ean13: 'ean_13', ean8: 'ean_8', upc_a: 'upc_a', upc_e: 'upc_e', datamatrix: 'data_matrix', qr: 'qr_code',
};

export const expoBarcodeTypes = Object.keys(expoFormats) as BarcodeType[];

export function readExpoBarcode(event: Pick<BarcodeScanningResult, 'type' | 'raw' | 'data'>) {
  const format = expoFormats[event.type as BarcodeType];
  return format ? { format, value: event.raw || event.data || '' } : null;
}

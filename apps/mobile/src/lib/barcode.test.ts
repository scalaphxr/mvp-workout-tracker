import { describe, expect, it } from 'vitest';

import { readExpoBarcode } from '../components/scanner-camera.types';
import { normalizeBarcode, type BarcodeFormat } from './barcode';

describe('normalizeBarcode', () => {
  it.each<[string, BarcodeFormat | undefined, string | null]>([
    ['4607025392408', 'ean_13', '4607025392408'],
    ['4607025392409', 'ean_13', null],
    ['96385074', 'ean_8', '96385074'],
    ['96385075', 'ean_8', null],
    ['036000291452', 'upc_a', '0036000291452'],
    ['036000291453', 'upc_a', null],
    ['036000291452', 'ean_13', '0036000291452'],
    ['0036000291452', 'ean_13', '0036000291452'],
    ['00036000291452', undefined, '0036000291452'],
    ['04252614', 'upc_e', '0042100005264'],
    ['04252615', 'upc_e', null],
    ['042100005264', 'upc_e', '0042100005264'],
    ['0042100005264', 'upc_e', '0042100005264'],
    ['0042100005265', 'upc_e', null],
    ['00000096385074', undefined, '96385074'],
    ['0000096385074', 'ean_13', '96385074'],
    ['0100000096385074', 'data_matrix', '96385074'],
    ['0100036000291452', 'data_matrix', '0036000291452'],
    ['0114607025392405', 'data_matrix', '14607025392405'],
    ["\x1d0104607025392408215'ABC", 'data_matrix', '4607025392408'],
    [']d201046070253924081726123110LOT\x1d21SERIAL\x1d91ABCD\x1d92SIGNATURE', 'data_matrix', '4607025392408'],
    [']d2(17)261231(01)04607025392408(10)LOT(21)SERIAL', 'data_matrix', '4607025392408'],
    ['FNC1010460702539240821ABC', undefined, '4607025392408'],
    ['0104607025392409215ABC', 'data_matrix', null],
    ['(01)04607025392408(17)2612', 'data_matrix', null],
    ['(01)0460702539240810LOT', 'data_matrix', null],
    ['01046070253924081726X231', 'data_matrix', null],
    ['010460702539240810\x1d21SERIAL', 'data_matrix', null],
    ['01046070253924080104607025392408', 'data_matrix', null],
    ['(02)04607025392408(21)SERIAL', 'data_matrix', null],
    ['10LOT0104607025392408', 'data_matrix', null],
    ['96385074', 'data_matrix', null],
    ['https://example.test/01/04607025392408', 'qr_code', '4607025392408'],
    ['https://example.test/01/04607025392409', 'qr_code', null],
    ['https://example.test/shop/01/00036000291452/22/2A/10/LOT/21/SER%2F123?17=261231', 'qr_code', '0036000291452'],
    ['https://example.test/01/00000096385074?17=281231', 'data_matrix', '96385074'],
    ['https://example.test/01/96385074', 'qr_code', null],
    ['https://example.test/01/04607025392408/21', 'qr_code', null],
    ['https://example.test/?01=04607025392408', 'qr_code', null],
    ['https://example.test/414/9506000134352/01/04607025392408', 'qr_code', null],
    ['https://example.test/products/96385074?code=96385074&gtin=04607025392408', 'qr_code', null],
    ['https://example.test/code?code=96385074', 'qr_code', null],
    ['mvp://code?code=K4RT-Q6V8', 'qr_code', null],
    ['exp://192.0.2.1:8081/--/code?code=K4RT-Q6V8', 'qr_code', null],
    ['96385074', 'qr_code', null],
    ['javascript:4607025392408', 'qr_code', null],
  ])('normalizes %s as %s to %s', (value, format, expected) => {
    expect(normalizeBarcode(value, format)).toBe(expected);
  });
});

it.each([
  [{ type: 'datamatrix', raw: '010460702539240810LOT\x1d17261231', data: 'different display value' }, '4607025392408'],
  [{ type: 'ean13', data: '036000291452' }, '0036000291452'],
  [{ type: 'ean13', data: '4607025392408' }, '4607025392408'],
  [{ type: 'ean8', data: '96385074' }, '96385074'],
  [{ type: 'upc_a', data: '036000291452' }, '0036000291452'],
  [{ type: 'upc_e', data: '04252614' }, '0042100005264'],
  [{ type: 'qr', data: 'https://example.test/01/04607025392408' }, '4607025392408'],
])('uses the Expo scan payload %j', (event, expected) => {
  const decoded = readExpoBarcode(event);
  expect(decoded && normalizeBarcode(decoded.value, decoded.format)).toBe(expected);
});

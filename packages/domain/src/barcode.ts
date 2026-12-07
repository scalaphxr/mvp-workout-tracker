export const barcodeFormats = ['ean_13', 'ean_8', 'upc_a', 'upc_e', 'data_matrix', 'qr_code'] as const;
export type BarcodeFormat = typeof barcodeFormats[number];

export function hasGtinChecksum(code: string): boolean {
  if (!/^(?:\d{8}|\d{12,14})$/.test(code) || /^0+$/.test(code)) return false;
  let total = 0;
  for (let i = code.length - 2; i >= 0; i--) {
    total += Number(code[i]) * ((code.length - i) % 2 === 0 ? 3 : 1);
  }
  return (10 - total % 10) % 10 === Number(code.at(-1));
}

export function gtinKey(code: string): string | null {
  return hasGtinChecksum(code) ? code.padStart(14, '0') : null;
}

export function restrictedRetailCode(barcode: string) {
  return /^(?:2\d{12}|02\d{11})$/.test(barcode);
}

export function expandUpcE(code: string): string | null {
  if (!/^[01]\d{7}$/.test(code)) return null;
  const [system, a, b, c, d, e, branch, check] = code;
  const body = branch === '0' || branch === '1' || branch === '2' ? `${a}${b}${branch}0000${c}${d}${e}`
    : branch === '3' ? `${a}${b}${c}00000${d}${e}`
    : branch === '4' ? `${a}${b}${c}${d}00000${e}`
    : `${a}${b}${c}${d}${e}0000${branch}`;
  const expanded = `${system}${body}${check}`;
  return hasGtinChecksum(expanded) ? expanded : null;
}

function numericBarcode(code: string, format?: BarcodeFormat): string | null {
  if (format === 'upc_e') {
    const expanded = expandUpcE(code);
    if (expanded) return `0${expanded}`;
    // ZXing can report UPC-E with an already expanded UPC-A or GTIN-13 value.
    if (/^[01]\d{11}$|^0[01]\d{11}$/.test(code)) return numericBarcode(code);
    return null;
  }
  // Expo's iOS camera labels UPC-A as EAN-13 but removes the leading zero.
  if (format === 'ean_8' && code.length !== 8 || format === 'ean_13' && ![12, 13].includes(code.length) ||
    format === 'upc_a' && code.length !== 12) return null;
  if (!hasGtinChecksum(code)) {
    const expanded = format === undefined ? expandUpcE(code) : null;
    return expanded && `0${expanded}`;
  }
  const padded = code.padStart(14, '0');
  if (padded.startsWith('000000')) return padded.slice(6);
  if (code.length === 14 && code.startsWith('0')) return code.slice(1);
  return code.length === 12 ? `0${code}` : code;
}

// Include keys stored before all equivalent GTIN lengths normalized to the same value.
export function barcodeLookupKeys(barcode: string): string[] {
  const padded = barcode.padStart(14, '0');
  return [...new Set([barcode, ...[14, 13, 12].flatMap((length) =>
    /^0*$/.test(padded.slice(0, 14 - length)) ? [padded.slice(14 - length)] : [])])];
}

const fixedFields = new Map([
  ['01', 14], ['02', 14], ['11', 6], ['12', 6], ['13', 6], ['15', 6], ['16', 6], ['17', 6], ['20', 2],
]);
const variableFields = new Map([
  ['10', 20], ['21', 20], ['22', 20], ['30', 8], ['37', 8], ['235', 28], ['240', 30], ['241', 30],
  ['90', 30], ['91', 90], ['92', 90], ['93', 90], ['94', 90], ['95', 90], ['96', 90], ['97', 90], ['98', 90], ['99', 90],
]);

function elementStringGtin(text: string): string | null {
  const bracketed = text.startsWith('(');
  let gtin: string | null = null;
  while (text) {
    const ai = bracketed ? /^\((\d{2,4})\)/.exec(text)?.[1]
      : /^(?:23[5]|24[01]|3[1-6]\d{2}|\d{2})/.exec(text)?.[0];
    if (!ai) return null;
    text = text.slice(ai.length + (bracketed ? 2 : 0));
    const fixed = fixedFields.get(ai) ?? (/^3[1-6]\d{2}$/.test(ai) ? 6 : undefined);
    const separator = bracketed ? /\(\d{2,4}\)|\x1d/ : /\x1d/;
    const end = text.search(separator);
    const value = text.slice(0, bracketed || !fixed ? (end === -1 ? text.length : end) : fixed);
    if (fixed ? value.length !== fixed || !/^\d+$/.test(value)
      : !value || value.length > (variableFields.get(ai) ?? (bracketed ? 90 : 0)) ||
        !/^[\x21-\x7e]+$/.test(value) || (ai === '30' || ai === '37') && !/^\d+$/.test(value)) return null;
    if (ai === '01') {
      if (gtin) return null;
      gtin = numericBarcode(value);
      if (!gtin) return null;
    }
    text = text.slice(value.length);
    if (text.startsWith('\x1d')) text = text.slice(1);
  }
  return gtin;
}

function digitalLinkGtin(text: string): string | null {
  try {
    const url = new URL(text);
    if (!['https:', 'http:'].includes(url.protocol) || url.username || url.password) return null;
    const path = url.pathname.replace(/\/$/, '');
    // AI 01 is the primary key. Qualifiers can follow it in GS1 order.
    const gtin = /\/01\/(\d{14})(?:\/235\/[^/]+|(?:\/22\/[^/]+)?(?:\/10\/[^/]+)?(?:\/21\/[^/]+)?)$/.exec(path);
    return gtin?.[1] && !/\/\d{2,4}\//.test(path.slice(0, gtin.index + 1)) ? numericBarcode(gtin[1]) : null;
  } catch {
    return null;
  }
}

export function normalizeBarcode(raw: string, format?: BarcodeFormat): string | null {
  if (raw.length > 4096) return null;
  const text = raw.trim();
  if (format === 'qr_code') return digitalLinkGtin(text);
  if (format === undefined || format === 'data_matrix') {
    if (/^https?:\/\//i.test(text)) return digitalLinkGtin(text);
    const elements = text.replace(/^(?:\]d2|\]Q3|\x1d|\[FNC1\]|<FNC1>|FNC1)+/i, '');
    if (format === 'data_matrix' || elements !== text || !/^\d{8}$|^\d{12,14}$/.test(text)) {
      return elementStringGtin(elements);
    }
  }
  return numericBarcode(text, format);
}

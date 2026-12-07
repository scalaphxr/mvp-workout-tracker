"""Extract explicit market labels from the complete official Open Food Facts TSV.gz."""
import argparse
import csv
import gzip
import io
import json
from pathlib import Path
import re

MARKETS = set('russia kazakhstan belarus uzbekistan kyrgyzstan armenia azerbaijan tajikistan moldova'.split())
MARKETS = {'en:' + market for market in MARKETS}
AMOUNT = r'\s*(?:(?:\d+\s*[x×*]\s*))?\d+(?:[.,]\d+)?\s*'
MASS = re.compile(AMOUNT + r'(?:g|kg|г|кг)\s*[℮]?\s*', re.IGNORECASE)
VOLUME = re.compile(AMOUNT + r'(?:ml|cl|dl|l|мл|л)\s*[℮]?\s*', re.IGNORECASE)


def explicit_basis(*labels):
    mass = any(MASS.fullmatch(label or '') for label in labels)
    volume = any(VOLUME.fullmatch(label or '') for label in labels)
    if mass and not volume:
        return '100g'
    if volume and not mass:
        return '100ml'
    return None


def extract(source, output, target_codes, limit):
    seen = {code: [] for code in target_codes}
    counts = dict.fromkeys(sorted(MARKETS), 0)
    examined = selected = 0
    csv.field_size_limit(16 * 1024 * 1024)
    temporary = output.with_suffix('.tmp')
    with (gzip.open(source, 'rt', encoding='utf-8', newline='') as stream,
          temporary.open('wb') as output_bytes,
          gzip.GzipFile(filename='', fileobj=output_bytes, mode='wb', mtime=0) as compressed,
          io.TextIOWrapper(compressed, encoding='utf-8', newline='\n') as dest):
        rows = csv.DictReader(stream, delimiter='\t')
        needed = ('code', 'product_name', 'generic_name', 'brands', 'countries_tags', 'last_modified_t')
        missing = set(needed).difference(rows.fieldnames or [])
        if missing:
            raise ValueError(f'Missing OFF columns: {missing}')
        for row in rows:
            examined += 1
            tags = (row['countries_tags'] or '').split(',')
            explicit = MARKETS.intersection(tags)
            code = row['code']
            if code in seen:
                seen[code].append({'markets': sorted(explicit), 'has_name': bool(row['product_name']),
                                   'nutrient_fields_present': [key for key, value in row.items()
                                                               if key and key.endswith('_100g') and value]})
            if explicit and code and row['product_name']:
                selected += 1
                for market in explicit:
                    counts[market] += 1
                record = {key: row[key] for key in needed}
                record['quantity'] = row.get('quantity')
                record['serving_size'] = row.get('serving_size')
                for field in ('ingredients_text', 'allergens', 'traces', 'image_nutrition_url', 'image_ingredients_url', 'image_url'):
                    if row.get(field):
                        record[field] = row[field]
                record['countries_tags'] = tags
                record['categories_tags'] = (row.get('categories_tags') or '').split(',')
                record['data_quality_errors_tags'] = (row.get('data_quality_errors_tags') or '').split(',') if row.get('data_quality_errors_tags') else []
                # OFF normalizes to 100 g or 100 ml. Use a stated package or
                # serving amount when they do not disagree about the unit.
                basis = explicit_basis(row.get('quantity'), row.get('serving_size'))
                record['nutrition_data_per'] = basis or 'unknown'
                record['nutriments'] = {key: value for key, value in row.items() if key and key.endswith('_100g') and value}
                dest.write(json.dumps(record, ensure_ascii=False) + '\n')
            if limit is not None and examined >= limit:
                break
    temporary.replace(output)
    print(json.dumps({'examined': examined, 'selected': selected, 'markets': counts, 'diagnostics': seen,
                      'complete': limit is None or examined < limit}, ensure_ascii=False))


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('source', type=Path)
    parser.add_argument('output', type=Path)
    parser.add_argument('--diagnostic-code', action='append', default=[])
    parser.add_argument('--limit', type=int)
    args = parser.parse_args()
    extract(args.source, args.output, args.diagnostic_code, args.limit)

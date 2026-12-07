import argparse
import gzip
import json
from pathlib import Path


def records(path):
    with gzip.open(path, 'rt', encoding='utf-8') as stream:
        for line in stream:
            yield json.loads(line)


def controls(directory, size, countries=('RU', 'KZ'), exclude=frozenset(), after=None):
    locations = {
        row['id']: row['osm_address_country_code'].upper()
        for row in records(directory / 'prices-locations.jsonl.gz')
        if (row.get('osm_address_country_code') or '').upper() in countries
    }
    latest = {country: {} for country in countries}
    for row in records(directory / 'prices.jsonl.gz'):
        country = locations.get(row.get('location_id'))
        code = row.get('product_code')
        if not country or not code or code in exclude or (after and (row.get('date') or '') <= after):
            continue
        previous = latest[country].get(code)
        if previous is None or (row.get('date') or '') > (previous.get('date') or ''):
            latest[country][code] = {
                key: row.get(key) for key in ('product_code', 'product_name', 'date', 'location_id')
            }

    observed_codes = set().union(*(found.keys() for found in latest.values()))
    food_names = {
        row['code']: row.get('product_name')
        for row in records(directory / 'prices-products.jsonl.gz')
        if row.get('source') == 'off' and row.get('code') in observed_codes
    }
    for country, found in latest.items():
        food = [dict(row, product_name=food_names[code] or row['product_name'])
                for code, row in found.items() if code in food_names]
        food.sort(key=lambda row: (row['date'] or '', row['product_code']), reverse=True)
        print(f'{country}: {len(food)} eligible food codes, selected {min(size, len(food))}')
        latest[country] = food[:size]
    return latest


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description='Sample distinct food GTINs from Open Prices store observations')
    parser.add_argument('directory', type=Path, help='Directory with the three Open Prices JSONL.gz snapshots')
    parser.add_argument('output', type=Path)
    parser.add_argument('--size', default=30, type=int)
    parser.add_argument('--countries', default='RU,KZ', help='Comma-separated ISO country codes')
    parser.add_argument('--exclude', type=Path, help='Frozen benchmark JSON whose codes must be omitted')
    parser.add_argument('--after', help='Only include observations after this YYYY-MM-DD date')
    args = parser.parse_args()
    if args.size < 1:
        parser.error('--size must be positive')
    countries = tuple(dict.fromkeys(code.strip().upper() for code in args.countries.split(',') if code.strip()))
    excluded = set()
    if args.exclude:
        with args.exclude.open(encoding='utf-8') as fixture:
            excluded = {item['product_code'] for records in json.load(fixture).values() for item in records}
    args.output.write_text(json.dumps(controls(args.directory, args.size, countries, excluded, args.after),
                                      ensure_ascii=False), encoding='utf-8')

import argparse
import gzip
import io
import json
import re
from pathlib import Path

import pyarrow.parquet as parquet
import requests


COLUMNS = [
    'code', 'product_name', 'generic_name', 'lang', 'brands', 'nutrition_data_per',
    'serving_quantity', 'serving_size', 'serving_quantity_unit', 'quantity', 'product_quantity',
    'product_quantity_unit', 'countries_tags', 'categories_tags', 'nutriments', 'obsolete',
    'data_quality_errors_tags', 'last_modified_t', 'nutrition_data_prepared_per', 'ingredients_text',
    'allergens_tags', 'traces_tags', 'selected_images', 'image_nutrition_url', 'image_ingredients_url',
]
REGIONS = {
    'en:russia': ('460', '470'),
    'en:kazakhstan': ('487', '488'),
}


class RemoteParquet(io.RawIOBase):
    """Fetch only the byte ranges requested by the parquet reader."""

    def __init__(self, revision):
        self.url = f'https://huggingface.co/datasets/openfoodfacts/product-database/resolve/{revision}/food.parquet'
        self.session = requests.Session()
        self.offset = 0
        with self.session.get(self.url, headers={'Range': 'bytes=0-0'}, stream=True, timeout=30) as response:
            if response.status_code != 206:
                raise OSError(f'Parquet range request returned HTTP {response.status_code}')
            self.size = int(response.headers['Content-Range'].split('/')[-1])
            self.direct = response.url

    def readable(self):
        return True

    def seekable(self):
        return True

    def tell(self):
        return self.offset

    def seek(self, offset, whence=io.SEEK_SET):
        if whence == io.SEEK_CUR:
            offset += self.offset
        elif whence == io.SEEK_END:
            offset += self.size
        self.offset = offset
        return offset

    def read(self, count=-1):
        count = min(self.size if count < 0 else count, self.size - self.offset)
        if count <= 0:
            return b''
        start = self.offset
        end = start + count - 1
        for url in (self.direct, self.url):
            with self.session.get(url, headers={'Range': f'bytes={start}-{end}'}, stream=True, timeout=40) as response:
                if response.status_code == 206 and response.headers.get('Content-Range') == f'bytes {start}-{end}/{self.size}':
                    data = response.content
                    if len(data) != count:
                        raise OSError('Incomplete parquet byte range')
                    self.offset += count
                    return data
        raise OSError(f'Parquet byte range {start}-{end} unavailable')

    def readinto(self, buffer):
        data = self.read(len(buffer))
        buffer[:len(data)] = data
        return len(data)

    def close(self):
        self.session.close()
        super().close()


def scopes(code):
    return {region for region, (low, high) in REGIONS.items() if code and low <= code < high}


def candidate_groups(reader, radius):
    index = reader.metadata.schema.names.index('code')
    candidates = set()
    for group in range(reader.num_row_groups):
        stats = reader.metadata.row_group(group).column(index).statistics
        if stats and stats.has_min_max and (scopes(stats.min) or scopes(stats.max)):
            candidates.update(range(max(0, group - radius), min(reader.num_row_groups, group + radius + 1)))
    return sorted(candidates)


def expand_record(row):
    for key in ('product_name', 'generic_name'):
        values = {item['lang']: item['text'] for item in row.pop(key) or [] if item['text']}
        preferred = (values.get(lang) for lang in (row['lang'], 'main', 'ru', 'en'))
        row[key] = next((name for name in preferred if name), next(iter(values.values()), None))
        for lang in ('ru', 'en', 'kk', 'be', 'uz', 'ky', 'hy', 'az', 'tg', 'ro'):
            row[key + '_' + lang] = values.get(lang)
    row['nutriments'] = {
        f"{nutrient['name']}_{field}": nutrient[field]
        for nutrient in row.get('nutriments') or []
        for field in ('value', 'unit', 'modifier', '100g', 'serving', 'prepared_value', 'prepared_unit',
                      'prepared_modifier', 'prepared_100g', 'prepared_serving') if nutrient.get(field) is not None
    }
    ingredients = row.get('ingredients_text')
    if isinstance(ingredients, list):
        localized = {item['lang']: item['text'] for item in ingredients if item.get('text')}
        row['ingredients_text'] = localized.get(row['lang']) or localized.get('main') or localized.get('en')
        row['ingredients_text_ru'] = localized.get('ru')
    return row


def projected_columns(reader):
    available = reader.schema_arrow.names
    return [column for column in COLUMNS if column in available]


def sample(revision, output, radius):
    counts = dict.fromkeys(REGIONS, 0)
    with RemoteParquet(revision) as source, gzip.open(output, 'wt', encoding='utf-8') as target:
        reader = parquet.ParquetFile(source, pre_buffer=True)
        candidates = candidate_groups(reader, radius)
        print(f'{len(candidates)} candidate row groups', flush=True)
        for group in candidates:
            written = 0
            for batch in reader.iter_batches(row_groups=[group], columns=projected_columns(reader), batch_size=250, use_threads=False):
                for row in batch.to_pylist():
                    code = row['code'] or ''
                    regions = scopes(code).intersection(row['countries_tags'] or [])
                    if len(code) != 13 or not regions or row['obsolete'] is True:
                        continue
                    target.write(json.dumps(expand_record(row), ensure_ascii=False) + '\n')
                    for region in regions:
                        counts[region] += 1
                    written += 1
            if written:
                print(f'row group {group}: {written}', flush=True)
    print(counts, flush=True)


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description='Sample regional Open Food Facts records by Parquet row group')
    parser.add_argument('revision', help='40-character revision of openfoodfacts/product-database')
    parser.add_argument('output', type=Path, help='Output JSONL.gz')
    parser.add_argument('--radius', type=int, default=2)
    args = parser.parse_args()
    if not re.fullmatch(r'[0-9a-f]{40}', args.revision) or not 0 <= args.radius <= 10:
        parser.error('Use a pinned revision and a radius from 0 to 10')
    sample(args.revision, args.output, args.radius)

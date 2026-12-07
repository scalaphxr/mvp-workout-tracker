"""Scan every row group of a pinned OFF Parquet snapshot for explicit markets."""
import argparse
from concurrent.futures import ThreadPoolExecutor
import gzip
import io
import json
from pathlib import Path
import re
import time

from importlib import import_module
import pyarrow.parquet as parquet

off = import_module('sample-off-regions')
MARKETS = {
    'en:russia', 'en:kazakhstan', 'en:belarus', 'en:uzbekistan', 'en:kyrgyzstan',
    'en:armenia', 'en:azerbaijan', 'en:tajikistan', 'en:moldova',
}


def extract(revision, folder, jobs, local):
    folder.mkdir(parents=True, exist_ok=True)
    pinned = folder / 'revision.txt'
    if pinned.exists() and pinned.read_text().strip() != revision:
        raise ValueError('This output directory belongs to another snapshot')
    pinned.write_text(revision + '\n')
    def open_source():
        return local.open('rb') if local else off.RemoteParquet(revision)

    with open_source() as source:
        reader = parquet.ParquetFile(source)
        total = reader.num_row_groups
        rows = reader.metadata.num_rows
    print(json.dumps({'revision': revision, 'groups': total, 'rows': rows}), flush=True)

    def group(part):
        destination = folder / f'{part:05d}.jsonl.gz'
        if destination.exists():
            return True
        for attempt in range(3):
            try:
                with open_source() as source:
                    reader = parquet.ParquetFile(source, pre_buffer=True)
                    tags = reader.read_row_group(part, columns=['countries_tags'], use_threads=False).column(0)
                    markets = [bool(MARKETS.intersection(value or [])) for value in tags.to_pylist()]
                    if any(markets):
                        table = reader.read_row_group(part, columns=off.projected_columns(reader), use_threads=False)
                        rows = table.filter(markets).to_pylist()
                    else:
                        rows = []
                temporary = destination.with_suffix('.tmp')
                with (temporary.open('wb') as file,
                      gzip.GzipFile(filename='', fileobj=file, mode='wb', mtime=0) as compressed,
                      io.TextIOWrapper(compressed, encoding='utf-8', newline='\n') as output):
                    for row in rows:
                        if not row['obsolete']:
                            output.write(json.dumps(off.expand_record(row), ensure_ascii=False) + '\n')
                temporary.replace(destination)
                print(f'{part}: {sum(markets)} rows with market evidence', flush=True)
                return True
            except (OSError, ValueError) as error:
                print(f'{part} attempt {attempt + 1}: {error}', flush=True)
                time.sleep(2 ** attempt)
        return False

    with ThreadPoolExecutor(max_workers=jobs) as pool:
        complete = sum(pool.map(group, range(total)))
    print(json.dumps({'completed': complete, 'total': total}), flush=True)
    if complete != total:
        raise SystemExit(1)


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('revision')
    parser.add_argument('output', type=Path)
    parser.add_argument('--jobs', type=int, default=3, choices=range(1, 9))
    parser.add_argument('--local', type=Path, help='Local copy of the exact pinned Parquet file')
    args = parser.parse_args()
    if not re.fullmatch(r'[0-9a-f]{40}', args.revision):
        parser.error('Specify a pinned commit SHA')
    extract(args.revision, args.output, args.jobs, args.local)

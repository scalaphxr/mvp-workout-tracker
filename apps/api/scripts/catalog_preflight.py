"""Read-only source inventory. Counts are review queues, not import permissions."""
import argparse
import csv
import hashlib
import io
import json
import re
import zipfile
from collections import Counter, defaultdict
from decimal import Decimal, InvalidOperation
from pathlib import Path

CATALOG = Path(__file__).resolve().parents[3] / 'packages/content/catalog'
MICRO = {1087, 1089, 1090, 1092, 1093, 1095, 1106, 1162, 1114, 1178}


def read(path):
    return json.loads(path.read_text(encoding='utf-8-sig'))


def key(text):
    # Keep decimals and percentages: milk 1.5% is not milk 15%.
    text = re.sub(r'(?<=\d)\s+%', '%', text or '')
    return re.sub(r'[^\w%]+', ' ', re.sub(r'(?<=\d)[.,](?=\d)', '_',
                  text.casefold().replace('ё', 'е'))).strip()


def known(value):
    try:
        number = Decimal(str(value).strip().replace(',', '.'))
        return number.is_finite() and number >= 0
    except InvalidOperation:
        return False


def exercise_audit(local, extra, remote):
    items = remote['results']
    if remote.get('next') or len({x['id'] for x in items}) != remote['count'] or len(items) != remote['count']:
        raise ValueError('Incomplete or duplicate wger pages')
    names = defaultdict(set)
    for item in local:
        for lang, tr in item['translations'].items():
            for name in [tr['name'], *tr.get('aliases', []), *extra.get(item['slug'], {}).get(lang, [])]:
                if key(name):
                    names[key(name)].add(item['slug'])
    counts = Counter(local=len(local), remote=len(items))
    for item in items:
        hits = set()
        for tr in item['translations']:
            if tr['language'] in (2, 5):
                for name in [tr['name'], *(a['alias'] for a in tr['aliases'])]:
                    hits.update(names.get(key(name), ()))
        state = 'ambiguous' if len(hits) > 1 else 'matched' if hits else 'unmatched'
        counts[state] += 1
        for field in ('images', 'videos', 'translations'):
            for resource in item[field]:
                counts[f'{field}_license_{resource.get("license")}'] += 1
                if not (resource.get('license_author') or '').strip():
                    counts[f'{field}_missing_author'] += 1
    return counts


def usda(path, dataset):
    with zipfile.ZipFile(path) as archive:
        if dataset == 'sr':
            def table(name):
                member, = [n for n in archive.namelist() if n.split('/')[-1] == name + '.csv']
                with archive.open(member) as stream:
                    yield from csv.DictReader(io.TextIOWrapper(stream, encoding='utf-8-sig'))
            fields = defaultdict(set)
            for row in table('food_nutrient'):
                if known(row['amount']):
                    fields[row['fdc_id']].add(int(row['nutrient_id']))
            for row in table('food'):
                yield row['fdc_id'], row['description'], fields[row['fdc_id']]
        else:
            member, = [n for n in archive.namelist() if n.endswith('.json')]
            with archive.open(member) as stream:
                rows = json.load(stream)['SurveyFoods' if dataset == 'survey' else 'FoundationFoods']
            for row in rows:
                yield str(row['fdcId']), row['description'], {
                    x['nutrient']['id'] for x in row['foodNutrients'] if known(x.get('amount'))}


def index_aliases(index, text):
    # food-import.ts joins aliases with spaces, losing phrase boundaries.
    phrase = f' {key(text)} '
    for token in phrase.split():
        index.setdefault(token, set()).add(phrase)


def possible_alias(index, label):
    if not index or not label:
        return False
    candidates = min((index.get(t, ()) for t in label.split()), key=len)
    return any(f' {label} ' in phrase for phrase in candidates)


def food_audit(rows, ids, names, proposed, aliases=None):
    counts = Counter()
    for uid, name, nutrients in rows:
        counts['rows'] += 1
        label = key(name)
        if uid in ids:
            counts['existing_id'] += 1
        elif not label or not {1003, 1004, 1005} <= nutrients or not nutrients & {1008, 2047, 2048, 1062}:
            counts['incomplete'] += 1
        elif label in names:
            counts['existing_name'] += 1
        elif label in proposed:
            counts['repeat_name'] += 1
        else:
            proposed.add(label)
            counts['review'] += 1
            if possible_alias(aliases, label):
                counts['review_possible_alias'] += 1
            counts['review_with_10'] += MICRO <= nutrients
    return counts


def ciqual(path, names, proposed, aliases=None):
    import openpyxl
    book = openpyxl.load_workbook(path, read_only=True)
    try:
        rows = book.active.values
        headers = [' '.join(str(x).split()) for x in next(rows)]
        def column(prefix):
            index, = [i for i, h in enumerate(headers) if h.startswith(prefix)]
            return index
        macros = [column(p) for p in ('Energie, Règlement UE N° 1169 2011 (kcal', 'Protéines, N x facteur de Jones', 'Glucides', 'Lipides')]
        micro = [column(p) for p in ('Calcium', 'Fer (', 'Magnésium', 'Potassium', 'Sodium', 'Zinc', 'Activité vitaminique A', 'Vitamine D (', 'Vitamine C (', 'Vitamine B12')]
        code, name = column('alim_code'), column('alim_nom_fr')
        counts = Counter()
        for row in rows:
            if not row[code]:
                continue
            counts['rows'] += 1
            label = key(row[name])
            if not label or not all(known(row[i]) for i in macros):
                counts['incomplete'] += 1
            elif label in names or label in proposed:
                counts['name_overlap'] += 1
            else:
                proposed.add(label)
                counts['review'] += 1
                if possible_alias(aliases, label):
                    counts['review_possible_alias'] += 1
                counts['review_with_10'] += all(known(row[i]) for i in micro)
        return counts
    finally:
        book.close()


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    for field in ('local', 'survey', 'sr', 'foundation', 'ciqual', 'wger'):
        parser.add_argument('--' + field, required=True, type=Path)
    args = parser.parse_args()
    report = {'sha256': {k: hashlib.sha256(v.read_bytes()).hexdigest() for k, v in vars(args).items()}}
    ids, names, proposed = set(), set(), set()
    aliases = {}
    with args.local.open(encoding='utf-8') as stream:
        for line in stream:
            row = json.loads(line)
            if row['source'] == 'usda':
                ids.add(str(row['provider_id']))
            names.update(key(row[k]) for k in ('name', 'name_en', 'name_ru'))
            index_aliases(aliases, row.get('aliases'))
    for item in read(CATALOG / 'nutrition-foods.json'):
        ids.add(str(item['id']))
        names.update(key(n) for n in [*item['name'].values(), *item['aliases']])
    for dataset in ('survey', 'sr', 'foundation'):
        report[dataset] = food_audit(usda(getattr(args, dataset), dataset), ids, names, proposed, aliases)
    report['ciqual'] = ciqual(args.ciqual, names, proposed, aliases)
    local = [x for path in (CATALOG / 'exercises').glob('*.json') for x in read(path)]
    report['wger'] = exercise_audit(local, read(CATALOG / 'exercise-aliases.json'), read(args.wger))
    print(json.dumps(report, indent=2, sort_keys=True))


if __name__ == '__main__':
    main()

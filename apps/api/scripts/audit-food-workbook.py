"""Reproduce the catalog metrics from the products sheet of an XLSX export."""

import argparse
from collections import Counter, defaultdict
from itertools import combinations
import json
import re

from openpyxl import load_workbook


def audit(path):
    workbook = load_workbook(path, read_only=True, data_only=True)
    rows = iter(workbook['Продукты'].values)
    columns = next(rows)
    counts = Counter()
    groups = defaultdict(list)
    nutrients = Counter()
    terms = {term: Counter(matches=0, complete=0, matches_without_brand=0) for term in ('латяо', 'айран', 'манты')}
    examples = []
    for values in rows:
        row = dict(zip(columns, values))
        name, code, basis = (row[key] for key in ('Название', 'Штрихкод', 'Основа расчёта'))
        macros = tuple(row[key] for key in ('Ккал', 'Белки, г', 'Жиры, г', 'Углеводы, г'))
        complete = all(value is not None for value in macros)
        has_size = isinstance(row['Упаковка'], (int, float)) and row['Упаковка'] > 0
        counts['rows'] += 1
        counts['complete'] += complete
        counts['complete_with_package'] += complete and has_size
        counts['packages'] += has_size
        counts['russian_names'] += any(re.search('[А-Яа-яЁё]', str(row[key] or '')) is not None
                                       for key in ('Название в базе', 'Название RU'))
        for key in columns[6:32]:
            nutrients[key] += row[key] is not None
        if code:
            groups[str(code)].append((basis, macros, complete))
        counts['barcode_name'] += bool(code and str(code) == str(name).strip())
        counts['raw_barcode_name'] += bool(code and str(code) == str(row['Название в базе']).strip())
        counts['portion_basis'] += basis in ('1 serving', '1 порция')
        sodium = row['Натрий, мг']
        extreme = basis in ('100 g', '100 г') and sodium is not None and sodium > 100_000
        counts['extreme_sodium_per_100_g'] += extreme
        names = ' '.join(str(row[key] or '') for key in (
            'Название', 'Название в базе', 'Название RU', 'Название EN', 'Поисковые варианты'
        )).casefold()
        search_text = names + ' ' + str(row['Бренд'] or '').casefold()
        for term, counter in terms.items():
            counter['matches_without_brand'] += term in names
            if term in search_text:
                counter['matches'] += 1
                counter['complete'] += complete
        if str(code) == '0008077102214' or ('tuna salad wrap' in search_text and 'whole foods' in search_text) or (
                'signature cafe' in search_text and 'chicken' in search_text and 'kale' in search_text):
            examples.append(dict(zip(('name', 'code', 'basis', 'package', 'macros', 'sodium_mg', 'id'),
                                     (name, code, basis, row['Упаковка'], macros, sodium, row['ID продукта']))))

    for group in groups.values():
        counts['repeated_barcodes'] += len(group) > 1
        for first, second in combinations(group, 2):
            if not (first[2] and second[2]):
                continue
            if first[0] != second[0]:
                counts['different_basis_pairs'] += 1
            elif any(abs(a - b) > threshold for a, b, threshold in zip(first[1], second[1], (20, 2, 2, 2))):
                counts['same_basis_conflicting_pairs'] += 1
    workbook.close()
    counts['distinct_raw_barcodes'] = len(groups)
    return {'metrics': counts, 'nutrients': nutrients, 'terms': terms, 'examples': examples}


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('workbook')
    print(json.dumps(audit(parser.parse_args().workbook), ensure_ascii=False, indent=2))

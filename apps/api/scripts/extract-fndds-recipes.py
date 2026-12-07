"""Convert the official FNDDS 2021–2023 workbooks to recipe import JSONL."""
import argparse
from itertools import groupby, islice
import json
from pathlib import Path

from openpyxl import load_workbook

NUTRIENTS = {208: 'kcal', 203: 'protein', 204: 'fat', 205: 'carbs', 291: 'fiber',
             269: 'sugar', 606: 'saturated_fat', 307: 'sodium_mg'}


def rows(path):
    book = load_workbook(path, read_only=True, data_only=True)
    try:
        yield from islice(book.worksheets[0].values, 2, None)
    finally:
        book.close()


def extract(ingredients, nutrients, food_nutrients, output):
    facts = {}
    for code, name, key, _, value, *_ in rows(nutrients):
        if key in NUTRIENTS and value is not None:
            facts.setdefault(str(code), {'name': name})[NUTRIENTS[key]] = value
    for values in rows(food_nutrients):
        code, name = values[:2]
        facts[str(code)] = dict(zip(
            ('name', 'kcal', 'protein', 'carbs', 'sugar', 'fiber', 'fat', 'saturated_fat', 'sodium_mg'),
            (name, *values[4:11], values[45]),
        ))
    with output.open('w', encoding='utf-8') as stream:
        for code, batch in groupby(rows(ingredients), key=lambda row: row[0]):
            records = list(batch)
            parts = [{'code': str(part[5]), 'text': part[6], 'quantity': part[7]}
                     for part in records if part[7] is not None and part[7] > 0]
            if len(parts) < 2:
                continue
            for item in parts:
                item['product'] = facts.get(item['code'])
            stream.write(json.dumps({'external_id': str(code), 'name': records[0][1], 'ingredients': parts},
                                    ensure_ascii=False) + '\n')


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    for name in ('ingredients', 'nutrients', 'food_nutrients', 'output'):
        parser.add_argument(name, type=Path)
    args = parser.parse_args()
    extract(args.ingredients, args.nutrients, args.food_nutrients, args.output)

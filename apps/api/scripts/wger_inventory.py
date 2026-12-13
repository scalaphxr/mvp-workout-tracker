"""Offline wger rights inventory. Emit UTF-8 JSON Lines to stdout only."""
import argparse
import json
import sys
from collections import Counter
from pathlib import Path


def records(page):
    rows = page['results']
    if page.get('next') or page.get('previous') or page['count'] != len(rows):
        raise ValueError('Incomplete offline snapshot')
    return rows


def valid_id(value):
    return type(value) is int and value > 0


def inventory(snapshot, licenses):
    catalog = {}
    for lic in records(licenses):
        key = lic.get('id')
        if not valid_id(key) or key in catalog:
            raise ValueError('Invalid or duplicate license ID')
        catalog[key] = lic
    exercises = records(snapshot)
    parents = Counter(e.get('id') for e in exercises)
    items = [(e, kind, a, f'wger.de#/results/{i}/{kind}s/{j}')
             for i, e in enumerate(exercises)
             for kind in ('image', 'video', 'translation')
             for j, a in enumerate(e[kind + 's'])]
    ids = Counter((k, a.get('id')) for _, k, a, _ in items)
    locales = Counter((e.get('id'), a.get('language'))
                      for e, k, a, _ in items if k == 'translation')
    for e, kind, a, source in items:
        eid, aid, lid = e.get('id'), a.get('id'), a.get('license')
        lic = catalog.get(lid) if valid_id(lid) else None
        reasons = ['verify_rights_and_attribution']
        if not valid_id(eid) or parents[eid] != 1:
            reasons.append('invalid_or_duplicate_exercise_id')
        if not valid_id(aid) or ids[kind, aid] != 1:
            reasons.append('invalid_or_duplicate_asset_id')
        if (not valid_id(a.get('exercise')) or a['exercise'] != eid or
                a.get('exercise_uuid', e.get('uuid')) != e.get('uuid')):
            reasons.append('exercise_mismatch')
        if not lic or not lic.get('url') or not lic.get('short_name'):
            reasons.append('unknown_or_incomplete_license')
        if not (a.get('license_author') or '').strip():
            reasons.append('missing_credit')
        if not (a.get('license_object_url') or '').strip():
            reasons.append('missing_original_source')
        if kind == 'translation':
            lang = a.get('language')
            if not valid_id(lang) or locales[eid, lang] != 1:
                reasons.append('invalid_or_duplicate_language')
            if not all((a.get(k) or '').strip() for k in ('name', 'description')):
                reasons.append('incomplete_translation')
        elif not (a.get(kind) or '').startswith(('https://', 'http://')):
            reasons.append('invalid_media_url')
        if a.get('is_ai_generated'):
            reasons.append('ai_generated')
        yield {'kind': kind, 'source': source, 'exercise_id': eid,
               'exercise_uuid': e.get('uuid'), 'asset': a, 'license': lic,
               'review_reasons': reasons, 'publication_allowed': False}


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('snapshot', type=Path)
    parser.add_argument('licenses', type=Path)
    args = parser.parse_args()
    for row in inventory(json.loads(args.snapshot.read_bytes()), json.loads(args.licenses.read_bytes())):
        sys.stdout.buffer.write((json.dumps(row, ensure_ascii=False) + '\n').encode())

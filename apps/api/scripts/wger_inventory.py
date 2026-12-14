"""Offline wger rights inventory. Emit UTF-8 JSON Lines to stdout only."""
import argparse
import json
import sys
from collections import Counter
from pathlib import Path
from urllib.parse import urlsplit


def records(page):
    rows = page['results']
    if page.get('next') or page.get('previous') or page['count'] != len(rows):
        raise ValueError('Incomplete offline snapshot')
    return rows


def valid_id(value):
    return type(value) is int and value > 0


def has_text(value):
    return isinstance(value, str) and bool(value.strip())


def plausible_url(value):
    # Syntax only: never fetch a link or infer rights from its shape.
    if not has_text(value) or any(c.isspace() or ord(c) < 32 for c in value):
        return False
    try:
        url = urlsplit(value)
        return (url.scheme in ('http', 'https') and bool(url.hostname)
                and url.username is None and '\\' not in value
                and url.port != 0)
    except ValueError:
        return False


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
        if not lic or not has_text(lic.get('url')) or not has_text(lic.get('short_name')):
            reasons.append('unknown_or_incomplete_license')
        if not has_text(a.get('license_author')):
            reasons.append('missing_credit')
        if not has_text(a.get('license_object_url')):
            reasons.append('missing_original_source')
        if kind == 'translation':
            lang = a.get('language')
            if not valid_id(lang) or locales[eid, lang] != 1:
                reasons.append('invalid_or_duplicate_language')
            if not all((a.get(k) or '').strip() for k in ('name', 'description')):
                reasons.append('incomplete_translation')
        else:
            reasons.extend(('verify_media_authorship', 'verify_media_license',
                            'verify_media_links'))
            if not plausible_url(a.get(kind)):
                reasons.append('invalid_media_url')
            if has_text(a.get('license_object_url')) and not plausible_url(a['license_object_url']):
                reasons.append('invalid_original_source_url')
            if a.get('license_author_url') and not plausible_url(a['license_author_url']):
                reasons.append('invalid_author_url')
            if lic and has_text(lic.get('url')) and not plausible_url(lic['url']):
                reasons.append('invalid_license_url')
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
    try:
        snapshot = json.loads(args.snapshot.read_bytes())
        licenses = json.loads(args.licenses.read_bytes())
    except (OSError, ValueError):
        parser.error('Cannot read snapshot or licenses as JSON')
    for row in inventory(snapshot, licenses):
        sys.stdout.buffer.write((json.dumps(row, ensure_ascii=False) + '\n').encode())

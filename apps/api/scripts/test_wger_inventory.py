import unittest
from typing import Any
from unittest.mock import patch

from wger_inventory import inventory


def page(*rows):
    return {'count': len(rows), 'results': rows}


class InventoryTest(unittest.TestCase):
    def setUp(self):
        self.lic = {'id': 1, 'short_name': 'CC0', 'url': 'https://example.invalid/license'}
        base = {'id': 2, 'exercise': 7, 'license': 1, 'license_author': 'Анна',
                'license_object_url': 'https://example.invalid/work'}
        self.exercise: dict[str, Any] = {
            'id': 7, 'images': [{**base, 'image': 'https://example.invalid/i'}],
            'videos': [{**base, 'video': 'https://example.invalid/v'}],
            'translations': [{**base, 'language': 8, 'name': 'Жим', 'description': 'Текст'}],
        }

    def rows(self):
        return list(inventory(page(self.exercise), page(self.lic)))

    @patch('socket.socket', side_effect=AssertionError('network'))
    def test_complete_still_blocked(self, _):
        rows = self.rows()
        self.assertEqual([r['kind'] for r in rows], ['image', 'video', 'translation'])
        self.assertEqual(rows[-1]['asset'], self.exercise['translations'][0])
        for r in rows:
            self.assertIs(r['publication_allowed'], False)
            expected = ['verify_rights_and_attribution']
            if r['kind'] != 'translation':
                expected += ['verify_media_authorship', 'verify_media_license', 'verify_media_links']
            self.assertEqual(r['review_reasons'], expected)
            self.assertEqual(r['license'], self.lic)
            self.assertEqual(r['exercise_id'], 7)

    @patch('socket.socket', side_effect=AssertionError('network'))
    def test_malformed_media_links(self, _):
        self.lic['url'] = 'https://example.invalid:bad/license'
        self.exercise['images'][0].update(image='https://', license_author_url='file:///author',
                                          license_object_url='https://bad host/work')
        self.exercise['videos'][0].update(video='https://[broken', license_author='  ',
                                          license_object_url=None, license=99)
        image, video, translation = self.rows()
        self.assertTrue({'invalid_media_url', 'invalid_original_source_url', 'invalid_author_url',
                         'invalid_license_url'} <= set(image['review_reasons']))
        self.assertTrue({'invalid_media_url', 'missing_credit', 'missing_original_source',
                         'unknown_or_incomplete_license'} <= set(video['review_reasons']))
        self.assertEqual(translation['review_reasons'], ['verify_rights_and_attribution'])
        for row in (image, video):
            self.assertIs(row['publication_allowed'], False)
            self.assertIn('verify_media_license', row['review_reasons'])

    def test_incomplete_media_license(self):
        self.lic.update(short_name=' ', url=' ')
        for row in self.rows()[:2]:
            self.assertIn('unknown_or_incomplete_license', row['review_reasons'])
            self.assertIs(row['publication_allowed'], False)

    def test_preserve_duplicates_and_missing_rights(self):
        a = self.exercise['translations'][0]
        a.update(license=99, license_author='', exercise=6)
        self.exercise['translations'].append(a.copy())
        rows = self.rows()
        self.assertEqual(len({r['source'] for r in rows}), 4)
        for r in rows[-2:]:
            self.assertIsNone(r['license'])
            self.assertTrue({'missing_credit', 'exercise_mismatch', 'invalid_or_duplicate_language',
                             'invalid_or_duplicate_asset_id'} <= set(r['review_reasons']))

    def test_reject_partial_or_ambiguous_snapshot(self):
        with self.assertRaises(ValueError):
            list(inventory(dict(page(), next='offline'), page()))
        with self.assertRaises(ValueError):
            list(inventory(page(), page(self.lic, self.lic)))

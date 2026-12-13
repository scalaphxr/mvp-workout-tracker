import unittest
from unittest.mock import patch

from wger_inventory import inventory


def page(*rows):
    return {'count': len(rows), 'results': rows}


class InventoryTest(unittest.TestCase):
    def setUp(self):
        self.lic = dict(id=1, short_name='CC0', url='https://example.invalid/license')
        base = dict(id=2, exercise=7, license=1, license_author='Анна',
                    license_object_url='https://example.invalid/work')
        self.exercise = dict(id=7, images=[dict(base, image='https://example.invalid/i')],
                             videos=[dict(base, video='https://example.invalid/v')],
                             translations=[dict(base, language=8, name='Жим', description='Текст')])

    def rows(self):
        return list(inventory(page(self.exercise), page(self.lic)))

    @patch('socket.socket', side_effect=AssertionError('network'))
    def test_complete_still_blocked(self, _):
        rows = self.rows()
        self.assertEqual([r['kind'] for r in rows], ['image', 'video', 'translation'])
        self.assertEqual(rows[-1]['asset'], self.exercise['translations'][0])
        for r in rows:
            self.assertIs(r['publication_allowed'], False)
            self.assertEqual(r['review_reasons'], ['verify_rights_and_attribution'])
            self.assertEqual(r['license'], self.lic)
            self.assertEqual(r['exercise_id'], 7)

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

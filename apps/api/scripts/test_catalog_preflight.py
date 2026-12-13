import unittest
from catalog_preflight import MICRO, exercise_audit, food_audit, index_aliases, key, known, possible_alias


class PreflightTests(unittest.TestCase):
    def test_numeric_zero_is_not_missing(self):
        for value in (0, '0', '1,5'):
            self.assertTrue(known(value))
        for value in (None, '', '-', 'traces', '<0,1', '-1', 'NaN', 'Infinity'):
            self.assertFalse(known(value))

    def test_name_normalization(self):
        self.assertEqual(key('Молоко 1,5%'), key(' молоко 1.5% '))
        self.assertNotEqual(key('Молоко 1,5%'), key('Молоко 15%'))

    def test_flat_aliases_are_review_hints_only(self):
        index = {}
        for text in (None, '', 'Whole milk Молоко 1,5 % lait entier'):
            index_aliases(index, text)
        for name in ('whole milk', 'молоко 1.5%', 'lait entier', 'milk молоко'):
            self.assertTrue(possible_alias(index, key(name)))
        for name in ('ilk', 'milk lait', 'молоко 15%', 'молоко 1.5', '5%'):
            self.assertFalse(possible_alias(index, key(name)))
        rows = [('1', 'Whole milk', {1003, 1004, 1005, 1008})]
        proposed = set()
        counts = food_audit(rows, set(), set(), proposed, index)
        self.assertEqual(counts['review_possible_alias'], 1)
        self.assertEqual(counts['review'], 1)
        self.assertEqual(food_audit(rows, set(), set(), proposed, index)['repeat_name'], 1)

    def test_match_order_and_cross_dataset_overlap(self):
        fields = MICRO | {1003, 1004, 1005, 1008}
        proposed = set()
        rows = [('1', 'A', fields), ('2', 'B', fields), ('3', 'C', MICRO), ('4', 'C', fields)]
        self.assertEqual(food_audit(rows, {'1'}, {'b'}, proposed), {
            'rows': 4, 'existing_id': 1, 'existing_name': 1, 'incomplete': 1,
            'review': 1, 'review_with_10': 1})
        self.assertEqual(food_audit(rows[-1:], set(), set(), proposed)['repeat_name'], 1)

    def test_wger_rejects_partial_or_duplicate_pages(self):
        for page in ({'count': 2, 'results': [{'id': 1}]},
                     {'count': 2, 'results': [{'id': 1}, {'id': 1}]}):
            with self.assertRaises(ValueError):
                exercise_audit([], {}, page)

    def test_ambiguous_alias_is_not_a_match(self):
        local = [{'slug': s, 'translations': {'en': {'name': s}}} for s in ('one', 'two')]
        remote = {'count': 1, 'results': [{'id': 1, 'images': [{'license': 1}], 'videos': [],
                  'translations': [{'language': 2, 'name': 'other', 'aliases': [{'alias': 'one'}]}]}]}
        counts = exercise_audit(local, {'two': {'en': ['one']}}, remote)
        self.assertEqual(counts['ambiguous'], 1)
        self.assertEqual(counts['matched'], 0)
        self.assertEqual(counts['images_missing_author'], 1)


if __name__ == '__main__':
    unittest.main()

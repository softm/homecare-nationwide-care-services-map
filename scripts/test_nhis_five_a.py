import gzip
import json
import unittest
from pathlib import Path

from nhis_five_a import annotate, read_awards


class FiveA(unittest.TestCase):
    def test_extract(self):
        awards = read_awards()
        self.assertEqual(len(awards), 187)
        self.assertEqual(len(awards['home-care', '31168000002'][1]), 6)
        self.assertEqual(len(awards['home-bath', '31168000002'][1]), 5)
        self.assertNotIn(('home-care', '31130500001'), awards)

    def test_no_transfer(self):
        rows = {'daycare': [{'i':'1','d':'a'}, {'i':'2','d':'b'}],
                'home-care': [{'i':'1','d':'a','nhisAYears':[1]}]}
        annotate(rows, {('daycare','1'):('a',[2010]), ('daycare','2'):('a',[2010])})
        self.assertEqual(rows['daycare'][0]['nhisAYears'], [2010])
        self.assertNotIn('nhisAYears', rows['daycare'][1])
        self.assertNotIn('nhisAYears', rows['home-care'][0])

    def test_published_indexes(self):
        awards = read_awards()
        root = Path(__file__).resolve().parents[1] / 'data/care'
        for service in {key[0] for key in awards}:
            with gzip.open(root / (service + '.json.gz')) as stream:
                rows = json.load(stream)
            before = [r.get('nhisAYears') for r in rows]
            annotate({service: rows}, awards)
            self.assertEqual(before, [r.get('nhisAYears') for r in rows])


if __name__ == '__main__':
    unittest.main()

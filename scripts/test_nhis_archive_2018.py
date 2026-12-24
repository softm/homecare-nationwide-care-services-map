"""Verify the archived NHIS rounds against the published UI projection."""
import gzip
import hashlib
import json
from pathlib import Path
import unittest
from nhis_evaluations import include_archived_round, read_evaluation_rows
from nhis_five_a import regular_streak

ROOT = Path(__file__).resolve().parents[1]


class Archive(unittest.TestCase):
    def test_archive(self):
        source = ROOT/'source-data/nhis_longtermcare_evaluations_20230926.csv'
        self.assertEqual(hashlib.sha256(source.read_bytes()).hexdigest(),
                         'a224de7ced4630713bc51d3dc7ec37b51de80db25792a170025a9549c87ff115')
        archive = read_evaluation_rows(source)
        self.assertEqual(sum(x['year'] == 2018 for rows in archive.values() for x in rows), 4287)
        document = json.loads((ROOT/'data/nhis/evaluations.json').read_text())
        include_archived_round(document)
        include_archived_round(document)
        self.assertEqual(document['years']['2018'],4287)
        self.assertEqual(document['count'],len(document['institutions']))
        self.assertEqual(document['recordCount'],sum(map(len,document['institutions'].values())))
        history = {}
        for prefix in range(11,16):
            with gzip.open(ROOT/f'data/nhis/evaluation-history/{prefix}.json.gz') as f:
                history.update(json.load(f)['institutions'])
        self.assertEqual(sum(x['year'] == 2018 for rows in history.values() for x in rows), 4287)
        for key, rows in history.items():
            self.assertEqual(document["institutions"][key], rows)
        with gzip.open(ROOT/'data/care/facility.json.gz') as f:
            for row in json.load(f):
                self.assertEqual(row.get('regularAYears', []), regular_streak(row,'facility',history.get(row['i'], [])))


if __name__ == '__main__':
    unittest.main()

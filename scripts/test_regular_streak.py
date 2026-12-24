import unittest
from nhis_five_a import regular_streak


class RegularStreak(unittest.TestCase):
    def test_cycles(self):
        for service, years in [('facility',[2018,2021,2025]), ('daycare',[2016,2019,2023]), ('home-care',[2017,2020,2024])]:
            past, current = [dict(service=service, evaluationType='regular', grade='A', year=y,
                                  date=f'{2022 if y==2021 else y}-06-10') for y in years[1:]]
            row = dict(ev=current, d='2010-01-01', g='A')
            run = lambda *items: regular_streak(row, service, [current, *items])
            self.assertEqual(run(past), years[1:])
            self.assertEqual(run(), [])
            self.assertEqual(run(dict(past, service='other')), [])
            self.assertEqual(run(dict(past, grade='B')), [])
            self.assertEqual(run(dict(past, year=years[0])), [])
            self.assertEqual(run(dict(past, evaluationType='followup')), [])
            self.assertEqual(run(past,dict(current,evaluationType='followup')), [])
            row['nhisAYears'] = [2009, 2011, 2013, *years[:2]]
            self.assertEqual(run(past), years)
            self.assertEqual(run(past,dict(past,year=years[0],grade='C',date='2018-01-01')),years[1:])
            row['g']='B'
            self.assertEqual(run(past), [])


if __name__ == '__main__':
    unittest.main()

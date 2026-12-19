import { test } from 'node:test';
import assert from 'node:assert/strict';
import { open, LANG_CODES } from './helpers.mjs';
import {
  WEEKENDS,
  isLeapYear,
  daysInMonth,
  parseISODate,
  formatISODate,
  toDayNumber,
  fromDayNumber,
  toUTCDate,
  todayLocal,
  compareDates,
  diffDays,
  dayOfWeek,
  dayOfYear,
  isoWeek,
  addMonths,
  diffCalendar,
  countWeekdays,
  between,
  addToDate,
  describeDate,
} from '../tools/date-calculator/tool.js';

const D = (text) => {
  const date = parseISODate(text);
  assert.ok(date, `test date ${text} should parse`);
  return date;
};
const iso = (date) => (date ? formatISODate(date) : null);

// ------------------------------------------------------------ pure logic ----

test('leap years follow the Gregorian rule', () => {
  assert.equal(isLeapYear(1900), false); // divisible by 100 but not by 400
  assert.equal(isLeapYear(2000), true); // divisible by 400
  assert.equal(isLeapYear(2100), false);
  assert.equal(isLeapYear(2024), true);
  assert.equal(isLeapYear(2023), false);
  assert.equal(isLeapYear(4), true);
  assert.equal(isLeapYear(1), false);
  assert.deepEqual(
    [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12].map((m) => daysInMonth(2023, m)),
    [31, 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31],
  );
  assert.equal(daysInMonth(2024, 2), 29);
  assert.equal(daysInMonth(1900, 2), 28);
  assert.equal(daysInMonth(2000, 2), 29);
});

test('parseISODate accepts only real dates in years 1–9999', () => {
  assert.deepEqual(parseISODate('2024-02-29'), { y: 2024, m: 2, d: 29 });
  assert.deepEqual(parseISODate('0001-01-01'), { y: 1, m: 1, d: 1 });
  assert.deepEqual(parseISODate('9999-12-31'), { y: 9999, m: 12, d: 31 });
  assert.deepEqual(parseISODate('0099-03-01'), { y: 99, m: 3, d: 1 }); // year 99, not 1999
  assert.deepEqual(parseISODate(' 2024-03-05 '), { y: 2024, m: 3, d: 5 });
  for (const bad of ['', '   ', null, undefined, '2023-02-29', '1900-02-29', '2024-02-30', '2024-04-31', '2024-13-01', '2024-00-10', '2024-01-00', '0000-01-01', '10000-01-01', '+10000-01-01', '2024-1-5', '24-01-05', '2024/01/05', '05.01.2024', 'today', '2024-01-05T00:00']) {
    assert.equal(parseISODate(bad), null, `"${bad}" is not a date`);
  }
  assert.equal(formatISODate({ y: 5, m: 1, d: 9 }), '0005-01-09');
  assert.equal(formatISODate({ y: 2024, m: 12, d: 31 }), '2024-12-31');
});

test('day numbers match published constants', () => {
  assert.equal(toDayNumber(D('1970-01-01')), 0);
  assert.equal(toDayNumber(D('1969-12-31')), -1);
  // 2000-01-01T00:00Z is Unix time 946684800 = 10957 days.
  assert.equal(toDayNumber(D('2000-01-01')), 946684800 / 86400);
  // Julian Day Numbers: 1970-01-01 is JDN 2440588 and 2000-01-01 is JDN 2451545.
  assert.equal(toDayNumber(D('2000-01-01')) + 2440588, 2451545);
  // The Gregorian calendar began on 1582-10-15, JDN 2299161.
  assert.equal(toDayNumber(D('1582-10-15')) + 2440588, 2299161);
  // Python: date(1,1,1).toordinal() - date(1970,1,1).toordinal() and the same for 9999-12-31.
  assert.equal(toDayNumber(D('0001-01-01')), -719162);
  assert.equal(toDayNumber(D('9999-12-31')), 2932896);
  // A 400-year Gregorian cycle is exactly 146097 days.
  assert.equal(diffDays(D('1600-03-01'), D('2000-03-01')), 146097);
});

test('day numbers agree with the engine’s own UTC calendar for every year 1–9999', () => {
  for (let y = 1; y <= 9999; y += 1) {
    for (const [m, d] of [
      [1, 1],
      [2, 28],
      [3, 1],
      [7, 31],
      [12, 31],
    ]) {
      const date = new Date(0);
      date.setUTCFullYear(y, m - 1, d); // Date.UTC would turn years 0–99 into 1900–1999
      const n = toDayNumber({ y, m, d });
      assert.equal(n * 86400000, date.getTime(), `${y}-${m}-${d}`);
      assert.deepEqual(fromDayNumber(n), { y, m, d });
      assert.equal(dayOfWeek({ y, m, d }), date.getUTCDay(), `weekday of ${y}-${m}-${d}`);
      assert.equal(toUTCDate({ y, m, d }).getTime(), date.getTime());
    }
  }
  // …and for every single day across two centuries.
  for (let n = toDayNumber(D('1899-12-25')); n <= toDayNumber(D('2101-01-07')); n += 1) {
    const date = new Date(n * 86400000);
    assert.deepEqual(fromDayNumber(n), { y: date.getUTCFullYear(), m: date.getUTCMonth() + 1, d: date.getUTCDate() });
  }
  assert.equal(toUTCDate(D('0005-01-01')).getUTCFullYear(), 5);
});

test('weekdays of famous dates', () => {
  const [SUN, MON, TUE, THU, FRI, SAT] = [0, 1, 2, 4, 5, 6];
  assert.equal(dayOfWeek(D('1970-01-01')), THU);
  assert.equal(dayOfWeek(D('1969-07-20')), SUN); // Moon landing
  assert.equal(dayOfWeek(D('2000-01-01')), SAT);
  assert.equal(dayOfWeek(D('2001-09-11')), TUE);
  assert.equal(dayOfWeek(D('1582-10-15')), FRI); // first day of the Gregorian calendar
  assert.equal(dayOfWeek(D('0001-01-01')), MON); // proleptic Gregorian
  assert.equal(dayOfWeek(D('9999-12-31')), FRI);
  assert.equal(dayOfWeek(D('2026-12-19')), SAT);
});

test('ISO 8601 week numbers at year boundaries', () => {
  // The contrived examples from the ISO week date article on Wikipedia, plus the brief's own.
  const cases = [
    ['2005-01-01', 2004, 53, 6],
    ['2005-01-02', 2004, 53, 7],
    ['2005-12-31', 2005, 52, 6],
    ['2006-01-01', 2005, 52, 7],
    ['2006-01-02', 2006, 1, 1],
    ['2006-12-31', 2006, 52, 7],
    ['2007-01-01', 2007, 1, 1],
    ['2007-12-30', 2007, 52, 7],
    ['2007-12-31', 2008, 1, 1],
    ['2008-01-01', 2008, 1, 2],
    ['2008-12-28', 2008, 52, 7],
    ['2008-12-29', 2009, 1, 1],
    ['2008-12-30', 2009, 1, 2],
    ['2008-12-31', 2009, 1, 3],
    ['2009-01-01', 2009, 1, 4],
    ['2009-12-31', 2009, 53, 4],
    ['2010-01-01', 2009, 53, 5],
    ['2010-01-02', 2009, 53, 6],
    ['2010-01-03', 2009, 53, 7],
    ['2010-01-04', 2010, 1, 1],
    ['2021-01-01', 2020, 53, 5],
    ['2021-01-03', 2020, 53, 7],
    ['2021-01-04', 2021, 1, 1],
    ['2024-12-29', 2024, 52, 7],
    ['2024-12-30', 2025, 1, 1],
    ['2026-01-01', 2026, 1, 4],
    ['2026-12-19', 2026, 51, 6],
    ['2020-12-31', 2020, 53, 4],
  ];
  for (const [date, year, week, weekday] of cases) {
    assert.deepEqual(isoWeek(D(date)), { year, week, weekday }, date);
  }
  // Week 1 always contains 4 January, and 28 December is always in the last week.
  for (let y = 1; y <= 9999; y += 1) {
    assert.deepEqual([isoWeek({ y, m: 1, d: 4 }).year, isoWeek({ y, m: 1, d: 4 }).week], [y, 1]);
    const last = isoWeek({ y, m: 12, d: 28 });
    assert.equal(last.year, y);
    assert.ok(last.week === 52 || last.week === 53);
  }
  // Years with 53 weeks between 2000 and 2030.
  const long = [];
  for (let y = 2000; y <= 2030; y += 1) if (isoWeek({ y, m: 12, d: 28 }).week === 53) long.push(y);
  assert.deepEqual(long, [2004, 2009, 2015, 2020, 2026]);
});

test('ISO week, weekday, day of year and day number match Python’s datetime', () => {
  // [date, isocalendar year, week, weekday, tm_yday, days since 1970-01-01] from CPython 3.13.
  const python = [
    ['7222-08-06', 7222, 31, 6, 218, 1918471], ['5497-03-12', 5497, 10, 5, 71, 1288281], ['5981-10-09', 5981, 41, 5, 282, 1465269],
    ['0914-02-01', 914, 5, 4, 32, -385665], ['3141-05-14', 3141, 20, 3, 134, 427832], ['4203-10-19', 4203, 42, 3, 292, 815877],
    ['2147-12-21', 2147, 51, 4, 355, 65002], ['8890-10-11', 8890, 41, 3, 284, 2527762], ['2107-08-08', 2107, 32, 1, 220, 50257],
    ['9884-05-29', 9884, 22, 4, 150, 2890678], ['0385-01-25', 385, 4, 5, 25, -578885], ['2109-09-14', 2109, 37, 6, 257, 51025],
    ['5652-09-27', 5652, 39, 5, 271, 1345093], ['8952-12-08', 8952, 49, 5, 343, 2550465], ['7873-11-22', 7873, 47, 6, 326, 2156352],
    ['4271-06-29', 4271, 26, 4, 180, 840602], ['5344-02-22', 5344, 8, 6, 53, 1232380], ['6983-08-12', 6983, 33, 2, 224, 1831184],
    ['1403-03-21', 1403, 12, 1, 80, -207014], ['3582-07-30', 3582, 30, 5, 211, 588981], ['2916-08-21', 2916, 34, 5, 234, 345752],
    ['9225-08-08', 9225, 32, 5, 220, 2650054], ['0817-02-24', 817, 8, 5, 55, -421070], ['1495-11-21', 1495, 47, 4, 325, -173166],
    ['0001-01-01', 1, 1, 1, 1, -719162], ['9999-12-31', 9999, 52, 5, 365, 2932896], ['1582-10-15', 1582, 41, 5, 288, -141427],
    ['1900-02-28', 1900, 9, 3, 59, -25509], ['1900-03-01', 1900, 9, 4, 60, -25508], ['2000-02-29', 2000, 9, 2, 60, 11016],
    ['1970-01-01', 1970, 1, 4, 1, 0], ['1969-12-31', 1970, 1, 3, 365, -1], ['1500-02-28', 1500, 9, 3, 59, -171606],
    ['2026-12-19', 2026, 51, 6, 353, 20806], ['0100-03-01', 100, 9, 1, 60, -682944], ['0099-12-31', 99, 53, 4, 365, -683004],
  ];
  for (const [date, year, week, weekday, yday, n] of python) {
    const d = D(date);
    assert.deepEqual(isoWeek(d), { year, week, weekday }, date);
    assert.equal(dayOfWeek(d), weekday % 7, date);
    assert.equal(dayOfYear(d), yday, date);
    assert.equal(toDayNumber(d), n, date);
    assert.deepEqual(fromDayNumber(n), d, date);
  }
  assert.equal(dayOfYear(D('2024-12-31')), 366);
  assert.equal(dayOfYear(D('2023-12-31')), 365);
  assert.equal(dayOfYear(D('2024-03-01')), 61);
  assert.equal(dayOfYear(D('2023-03-01')), 60);
});

test('diffDays counts whole days whatever the direction', () => {
  assert.equal(diffDays(D('2000-01-01'), D('2024-01-01')), 8766); // 24 × 365 + 6 leap days
  assert.equal(diffDays(D('2024-01-01'), D('2000-01-01')), -8766);
  assert.equal(diffDays(D('1900-02-28'), D('1900-03-01')), 1); // 1900 is not a leap year
  assert.equal(diffDays(D('2000-02-28'), D('2000-03-01')), 2); // 2000 is
  assert.equal(diffDays(D('0001-01-01'), D('9999-12-31')), 3652058);
  assert.equal(diffDays(D('2024-06-15'), D('2024-06-15')), 0);
  assert.equal(diffDays(D('2023-12-31'), D('2024-01-01')), 1);
  assert.equal(compareDates(D('2024-01-01'), D('2023-12-31')) > 0, true);
  assert.equal(compareDates(D('2024-01-01'), D('2024-01-01')), 0);
});

test('diffCalendar counts years, months and days the way people do', () => {
  // [start, end, years, months, days] worked out by hand.
  const cases = [
    ['2023-01-31', '2023-02-28', 0, 0, 28], // not yet a month: there is no 31 February to reach
    ['2023-01-31', '2023-03-01', 0, 1, 1], // one month takes you to "31 Feb" = 28 Feb, then 1 day
    ['2024-01-31', '2024-02-29', 0, 0, 29],
    ['2024-01-31', '2024-03-01', 0, 1, 1],
    ['2023-01-31', '2023-03-31', 0, 2, 0],
    ['2023-01-15', '2023-02-15', 0, 1, 0],
    ['2023-01-15', '2023-02-14', 0, 0, 30],
    ['2023-03-31', '2023-04-30', 0, 0, 30],
    ['2023-05-31', '2023-06-30', 0, 0, 30],
    ['2023-05-31', '2023-07-01', 0, 1, 1],
    ['2000-02-29', '2001-02-28', 0, 11, 30], // a leap-day birthday has not come round on 28 Feb
    ['2000-02-29', '2001-03-01', 1, 0, 1],
    ['2000-02-29', '2004-02-29', 4, 0, 0],
    ['1990-07-15', '2026-03-10', 35, 7, 23],
    ['2024-12-25', '2025-01-01', 0, 0, 7],
    ['2023-12-31', '2024-01-01', 0, 0, 1],
    ['2024-06-15', '2024-06-15', 0, 0, 0],
    ['2021-01-31', '2024-03-01', 3, 1, 1],
    ['0001-01-01', '9999-12-31', 9998, 11, 30],
  ];
  for (const [a, b, years, months, days] of cases) {
    assert.deepEqual(diffCalendar(D(a), D(b)), { years, months, days, reversed: false }, `${a} → ${b}`);
  }
  // The order does not matter; `reversed` reports it.
  assert.deepEqual(diffCalendar(D('2023-03-01'), D('2023-01-31')), { years: 0, months: 1, days: 1, reversed: true });
});

test('diffCalendar matches TC39 Temporal (PlainDate.until, largestUnit years)', () => {
  // Generated with @js-temporal/polyfill: [start, end, years, months, days, total days].
  const temporal = [
    ['1954-02-28', '2003-10-31', 49, 8, 3, 18142], ['2027-09-30', '2094-03-15', 66, 5, 15, 24273], ['1919-04-30', '2008-02-28', 88, 9, 29, 32446],
    ['2020-09-28', '2061-01-30', 40, 4, 2, 14734], ['1913-08-31', '2048-02-28', 134, 5, 28, 49124], ['1997-03-30', '2051-09-14', 54, 5, 15, 19891],
    ['1965-05-29', '1968-03-30', 2, 10, 1, 1036], ['1996-10-31', '2014-04-30', 17, 5, 30, 6390], ['1985-07-31', '2061-06-30', 75, 10, 30, 27728],
    ['1991-11-28', '1998-06-30', 6, 7, 2, 2406], ['1973-09-29', '2089-01-30', 115, 4, 1, 42127], ['2061-02-23', '2087-05-29', 26, 3, 6, 9591],
    ['1914-09-30', '1942-04-29', 27, 6, 30, 10073], ['1990-06-11', '2025-06-29', 35, 0, 18, 12802], ['1997-02-03', '2061-11-13', 64, 9, 10, 23659],
    ['1960-12-31', '1979-05-12', 18, 4, 12, 6706], ['1996-07-31', '2027-11-30', 31, 3, 30, 11444], ['2051-03-28', '2054-06-30', 3, 3, 2, 1190],
    ['2043-01-29', '2100-12-28', 57, 10, 29, 21152], ['1996-11-30', '2055-10-31', 58, 11, 1, 21519], ['1977-04-30', '2068-02-29', 90, 9, 30, 33177],
    ['2012-07-22', '2018-06-28', 5, 11, 6, 2167], ['1905-07-05', '2006-05-31', 100, 10, 26, 36855], ['2024-01-28', '2082-11-30', 58, 10, 2, 21491],
  ];
  for (const [a, b, years, months, days, total] of temporal) {
    assert.deepEqual(diffCalendar(D(a), D(b)), { years, months, days, reversed: false }, `${a} → ${b}`);
    assert.equal(diffDays(D(a), D(b)), total, `${a} → ${b}`);
  }
});

test('diffCalendar is always consistent with adding it back', () => {
  let seed = 42;
  const random = (lo, hi) => {
    seed = (seed * 1103515245 + 12345) & 0x7fffffff;
    return lo + (seed % (hi - lo + 1));
  };
  for (let i = 0; i < 20000; i += 1) {
    const a = fromDayNumber(random(toDayNumber(D('0001-01-01')), toDayNumber(D('9999-12-31'))));
    const b = fromDayNumber(random(toDayNumber(D('0001-01-01')), toDayNumber(D('9999-12-31'))));
    const [from, to] = compareDates(a, b) <= 0 ? [a, b] : [b, a];
    const r = diffCalendar(a, b);
    assert.ok(r.years >= 0 && r.months >= 0 && r.months < 12 && r.days >= 0 && r.days < 31, JSON.stringify(r));
    const anchor = addMonths(from, r.years * 12 + r.months).date;
    assert.equal(toDayNumber(anchor) + r.days, toDayNumber(to));
    // One more month would overshoot.
    assert.ok(compareDates(addMonths(from, r.years * 12 + r.months + 1).date, to) >= 0);
  }
});

test('countWeekdays counts working days, start included, end excluded', () => {
  const satSun = WEEKENDS['sat-sun'];
  assert.equal(countWeekdays(D('2024-01-01'), D('2024-01-08')), 5); // Monday to the next Monday
  assert.equal(countWeekdays(D('2024-03-01'), D('2024-03-04')), 1); // Fri, Sat, Sun
  assert.equal(countWeekdays(D('2024-03-02'), D('2024-03-04')), 0); // Sat, Sun
  assert.equal(countWeekdays(D('2024-03-04'), D('2024-03-04')), 0);
  assert.equal(countWeekdays(D('2024-03-04'), D('2024-03-01')), 1); // order does not matter
  // Whole years: 2024 (leap, starts on a Monday) has 262 weekdays, 2023 has 260.
  assert.equal(countWeekdays(D('2024-01-01'), D('2025-01-01'), satSun), 262);
  assert.equal(countWeekdays(D('2023-01-01'), D('2024-01-01'), satSun), 260);
  // 2024 has 52 Fridays, 52 Saturdays and 52 Sundays.
  assert.equal(countWeekdays(D('2024-01-01'), D('2025-01-01'), WEEKENDS['fri-sat']), 366 - 104);
  assert.equal(countWeekdays(D('2024-01-01'), D('2025-01-01'), WEEKENDS.sun), 366 - 52);
  assert.equal(countWeekdays(D('2024-03-01'), D('2024-03-04'), WEEKENDS['fri-sat']), 1); // only Sunday works
  assert.equal(countWeekdays(D('2024-03-01'), D('2024-03-04'), WEEKENDS.sun), 2); // Friday and Saturday
});

test('countWeekdays matches numpy.busday_count for all three weekends', () => {
  // [start, end, weekend, numpy.busday_count(start, end, weekmask)] from numpy 2.x.
  const numpy = [
    ['2023-10-24', '2089-03-28', 'sun', 20483], ['1956-02-28', '2094-03-07', 'sun', 43211], ['1963-07-01', '1973-08-03', 'fri-sat', 2634],
    ['1956-02-16', '2063-12-05', 'fri-sat', 28124], ['1939-08-06', '2017-08-29', 'sun', 24439], ['1998-09-05', '2039-01-07', 'sat-sun', 10524],
    ['2010-09-19', '2029-06-07', 'sun', 5859], ['1982-12-25', '2074-06-26', 'sat-sun', 23871], ['1933-12-02', '2069-04-07', 'sun', 42373],
    ['1901-12-10', '2052-04-02', 'sun', 47058], ['1938-08-09', '1969-07-08', 'fri-sat', 8065], ['2014-06-15', '2099-03-10', 'sat-sun', 22106],
    ['1929-08-10', '1997-09-04', 'sun', 21310], ['2013-09-15', '2093-12-06', 'sun', 25116], ['2029-04-24', '2064-10-09', 'sat-sun', 9252],
    ['1928-12-12', '2091-05-24', 'sat-sun', 42381], ['1909-03-05', '1913-06-11', 'sun', 1336], ['1919-05-22', '1924-07-28', 'fri-sat', 1352],
    ['1921-06-21', '2069-06-26', 'fri-sat', 38616], ['1910-10-27', '2035-07-10', 'sun', 39040], ['1998-04-14', '1999-03-04', 'sat-sun', 232],
    ['2074-10-06', '2094-05-25', 'sat-sun', 5121], ['1938-02-01', '2046-06-16', 'sun', 33928], ['1915-06-13', '1960-08-06', 'fri-sat', 11780],
    ['2021-01-31', '2024-03-01', 'sat-sun', 804],
  ];
  for (const [a, b, weekend, expected] of numpy) {
    assert.equal(countWeekdays(D(a), D(b), WEEKENDS[weekend]), expected, `${a} → ${b} (${weekend})`);
  }
  // The O(1) count equals counting one day at a time.
  for (const weekend of Object.values(WEEKENDS)) {
    for (let start = 0; start < 9; start += 1) {
      for (let length = 0; length < 40; length += 1) {
        let slow = 0;
        for (let n = start; n < start + length; n += 1) if (!weekend.includes(dayOfWeek(fromDayNumber(n)))) slow += 1;
        assert.equal(countWeekdays(fromDayNumber(start), fromDayNumber(start + length), weekend), slow);
      }
    }
  }
});

test('between() gives the whole picture, in either order', () => {
  const r = between(D('2021-01-31'), D('2024-03-01'));
  assert.equal(r.reversed, false);
  assert.equal(r.days, 1125); // 3 × 365 + 30
  assert.deepEqual(r.calendar, { years: 3, months: 1, days: 1 });
  assert.deepEqual([r.weeks, r.weekDays], [160, 5]);
  assert.deepEqual([r.workdays, r.weekendDays], [804, 321]);
  assert.deepEqual([r.hours, r.minutes], [27000, 1620000]);

  // Swapped: the same magnitudes, and it says so instead of going negative.
  const back = between(D('2024-03-01'), D('2021-01-31'));
  assert.equal(back.reversed, true);
  assert.deepEqual({ ...back, reversed: false }, r);
  assert.equal(iso(back.from), '2021-01-31');
  assert.equal(iso(back.to), '2024-03-01');

  // The brief's own examples.
  assert.deepEqual(between(D('2023-01-31'), D('2023-02-28')).calendar, { years: 0, months: 0, days: 28 });
  assert.deepEqual(between(D('2023-01-31'), D('2023-03-01')).calendar, { years: 0, months: 1, days: 1 });

  // Including the end date adds exactly one day to everything.
  const incl = between(D('2023-01-31'), D('2023-02-28'), { includeEnd: true });
  assert.equal(incl.days, 29);
  assert.deepEqual(incl.calendar, { years: 0, months: 1, days: 1 });
  assert.equal(incl.workdays, 21);
  assert.equal(incl.weekendDays, 8);
  const week = between(D('2024-01-01'), D('2024-01-07'), { includeEnd: true }); // Monday to Sunday
  assert.deepEqual([week.days, week.weeks, week.weekDays, week.workdays, week.weekendDays], [7, 1, 0, 5, 2]);
  const sameDay = between(D('2024-01-06'), D('2024-01-06'), { includeEnd: true }); // one Saturday
  assert.deepEqual([sameDay.days, sameDay.workdays, sameDay.weekendDays], [1, 0, 1]);
  const none = between(D('2024-01-06'), D('2024-01-06'));
  assert.deepEqual([none.days, none.workdays, none.weekendDays, none.hours], [0, 0, 0, 0]);
  assert.deepEqual(none.calendar, { years: 0, months: 0, days: 0 });

  // Weekend choice changes which days work.
  assert.equal(between(D('2024-03-01'), D('2024-03-04'), { weekend: WEEKENDS.sun }).workdays, 2);
  assert.equal(between(D('2024-03-01'), D('2024-03-04'), { weekend: WEEKENDS['fri-sat'] }).weekendDays, 2);

  // The far ends of the range, end date included (it runs one day past 9999-12-31).
  const all = between(D('0001-01-01'), D('9999-12-31'), { includeEnd: true });
  assert.equal(all.days, 3652059);
  assert.deepEqual(all.calendar, { years: 9999, months: 0, days: 0 });
  assert.equal(all.minutes, 3652059 * 1440);
});

test('addToDate clamps to the end of short months', () => {
  const add = (date, amounts, options) => {
    const r = addToDate(D(date), amounts, options);
    return r && [iso(r.date), r.clamped];
  };
  assert.deepEqual(add('2023-01-31', { months: 1 }), ['2023-02-28', true]);
  assert.deepEqual(add('2024-01-31', { months: 1 }), ['2024-02-29', true]);
  assert.deepEqual(add('2024-03-31', { months: -1 }), ['2024-02-29', true]);
  assert.deepEqual(add('2024-02-29', { years: 1 }), ['2025-02-28', true]);
  assert.deepEqual(add('2024-02-29', { years: 4 }), ['2028-02-29', false]);
  assert.deepEqual(add('2024-02-29', { years: -124 }), ['1900-02-28', true]);
  assert.deepEqual(add('2023-08-31', { months: 6 }), ['2024-02-29', true]);
  assert.deepEqual(add('2023-10-31', { months: 1 }), ['2023-11-30', true]);
  assert.deepEqual(add('2023-12-15', { months: 1 }), ['2024-01-15', false]);
  assert.deepEqual(add('2024-01-15', { months: -1 }), ['2023-12-15', false]);
  assert.deepEqual(add('2023-01-31', { months: 13 }), ['2024-02-29', true]);
  assert.deepEqual(add('2023-01-31', { years: 1, months: 1 }), ['2024-02-29', true]);
  // Months first (clamped), then days: 31 Jan + 1 month + 1 day = 1 March.
  assert.deepEqual(add('2024-01-31', { months: 1, days: 1 }), ['2024-03-01', true]);
  assert.equal(addToDate(D('2023-01-31'), { months: 1 }).wantedDay, 31);
  // Plain days and weeks.
  assert.deepEqual(add('2000-01-01', { days: 10000 }), ['2027-05-19', false]); // Python: date(2000,1,1) + timedelta(10000)
  assert.deepEqual(add('2024-02-28', { weeks: 1 }), ['2024-03-06', false]);
  assert.deepEqual(add('2023-02-28', { days: 1 }), ['2023-03-01', false]);
  assert.deepEqual(add('2024-03-01', { days: -1 }), ['2024-02-29', false]);
  assert.deepEqual(add('2024-12-31', { days: 1 }), ['2025-01-01', false]);
  assert.deepEqual(add('2024-06-15', {}), ['2024-06-15', false]);
  assert.deepEqual(add('2024-06-15'), ['2024-06-15', false]);
  // Years below 100 stay where they are (Date.UTC would move them to the 1900s).
  assert.deepEqual(add('0099-12-31', { days: 1 }), ['0100-01-01', false]);
  assert.deepEqual(add('0050-06-15', { years: 1 }), ['0051-06-15', false]);
});

test('addToDate matches TC39 Temporal (PlainDate.add, overflow constrain)', () => {
  // Generated with @js-temporal/polyfill: [date, years, months, weeks, days, result].
  const temporal = [
    ['2076-11-04', -26, -23, -7, -79, '2048-07-29'], ['1948-04-29', -2, -19, -6, -364, '1943-08-20'], ['1914-08-31', -7, -4, -16, -29, '1906-12-10'],
    ['1926-12-17', 12, 4, 1, 390, '1940-05-18'], ['2095-05-28', -14, -1, -18, -88, '2080-09-26'], ['2034-10-22', 9, 13, 13, 361, '2046-02-17'],
    ['1978-03-31', 17, 14, 6, 130, '1996-11-19'], ['1962-02-10', 10, 9, 20, 75, '1973-06-13'], ['1906-11-14', -21, -27, -8, -336, '1882-07-18'],
    ['2100-07-30', -4, -12, -19, -288, '2094-06-04'], ['1963-10-28', -5, -12, -8, -95, '1957-05-30'], ['2032-12-23', 14, 22, 16, 179, '2049-08-10'],
    ['1903-12-29', -4, -19, -9, -316, '1897-05-15'], ['2052-04-07', 0, 2, 1, 128, '2052-10-20'], ['1988-04-20', 11, 5, 15, 223, '2000-08-13'],
    ['1901-01-23', 0, 29, 3, 148, '1903-12-09'], ['1920-03-28', 9, 9, 5, 103, '1930-05-15'], ['2071-11-30', -8, 0, -20, -277, '2062-10-09'],
    ['2018-07-30', 5, 20, 4, 104, '2025-08-09'], ['1906-10-31', -6, -6, -3, -65, '1900-02-03'], ['1933-02-28', -6, -22, 0, -351, '1924-05-12'],
    ['1944-01-30', 19, 29, 1, 176, '1965-12-30'], ['1969-10-29', 14, 12, 4, 344, '1985-11-05'], ['1960-03-17', -11, -12, -9, -142, '1947-08-25'],
  ];
  for (const [date, years, months, weeks, days, expected] of temporal) {
    assert.equal(iso(addToDate(D(date), { years, months, weeks, days }).date), expected, `${date} + ${years}y ${months}m ${weeks}w ${days}d`);
  }
});

test('addToDate refuses what it cannot answer', () => {
  assert.equal(addToDate(D('9999-12-31'), { days: 1 }), null);
  assert.equal(addToDate(D('0001-01-01'), { days: -1 }), null);
  assert.equal(addToDate(D('9999-01-31'), { years: 1 }), null);
  assert.equal(addToDate(D('2024-01-01'), { years: 8000 }), null);
  assert.equal(addToDate(D('2024-01-01'), { years: -2024 }), null); // there is no year 0 here
  assert.equal(addToDate(D('2024-01-01'), { days: 1e15 }), null);
  assert.equal(addToDate(D('2024-01-01'), { months: 1e300 }), null);
  assert.equal(addToDate(D('2024-01-01'), { days: 1.5 }), null);
  assert.equal(addToDate(D('2024-01-01'), { weeks: NaN }), null);
  assert.equal(addToDate(D('2024-01-01'), { years: Infinity }), null);
  assert.equal(addToDate(D('9999-12-25'), { days: 10 }, { businessDays: true }), null);
  // Right up to the edges is fine.
  assert.equal(iso(addToDate(D('9999-12-30'), { days: 1 }).date), '9999-12-31');
  assert.equal(iso(addToDate(D('0001-01-02'), { days: -1 }).date), '0001-01-01');
  assert.equal(iso(addToDate(D('0001-01-01'), { years: 9998, months: 11, days: 30 }).date), '9999-12-31');
  assert.equal(iso(addToDate(D('9999-12-31'), { years: -9998, months: -11, days: -30 }).date), '0001-01-01');
  // An intermediate step past the edge is fine if the answer comes back inside.
  assert.equal(iso(addToDate(D('9999-06-15'), { years: 1, days: -366 }).date), '9999-06-15');
});

test('working days skip the chosen weekend', () => {
  const work = (date, days, weekend = 'sat-sun', extra = {}) => iso(addToDate(D(date), { days, ...extra }, { businessDays: true, weekend: WEEKENDS[weekend] }).date);
  // 2024-03-01 is a Friday.
  assert.equal(work('2024-03-01', 1), '2024-03-04'); // Friday + 1 = Monday
  assert.equal(work('2024-03-01', 5), '2024-03-08');
  assert.equal(work('2024-03-02', 1), '2024-03-04'); // Saturday + 1 = Monday (Excel WORKDAY agrees)
  assert.equal(work('2024-03-03', 1), '2024-03-04'); // Sunday + 1 = Monday
  assert.equal(work('2024-03-03', -1), '2024-03-01'); // Sunday − 1 = Friday
  assert.equal(work('2024-03-04', -1), '2024-03-01'); // Monday − 1 = Friday
  assert.equal(work('2024-03-02', 5), '2024-03-08'); // Mon, Tue, Wed, Thu, Fri
  assert.equal(work('2024-03-02', -5), '2024-02-26'); // Fri, Thu, Wed, Tue, Mon
  assert.equal(work('2024-03-02', 0), '2024-03-02'); // nothing to add: the date stays put
  assert.equal(work('2024-02-29', 10), '2024-03-14');
  assert.equal(work('2024-01-01', 260), '2024-12-30'); // 52 full weeks
  assert.equal(work('2024-01-01', 262), '2025-01-01'); // all of 2024's weekdays
  assert.equal(work('2024-02-29', 1, 'fri-sat'), '2024-03-03'); // Thursday + 1 = Sunday
  assert.equal(work('2024-03-02', 1, 'sun'), '2024-03-04'); // Saturday + 1 = Monday when only Sunday is off
  assert.equal(work('2024-03-01', 1, 'sun'), '2024-03-02');
  // Months are applied first, on the calendar; then the working days.
  assert.equal(work('2024-01-31', 10, 'sat-sun', { months: 1 }), '2024-03-14');
  // Weeks stay calendar weeks.
  assert.equal(work('2024-03-01', 1, 'sat-sun', { weeks: 1 }), '2024-03-11');
});

test('working-day offsets match numpy.busday_offset', () => {
  // [start, offset, weekend, result] with roll='backward' for positive offsets and 'forward' for negative ones.
  const numpy = [
    ['2023-10-24', -75, 'sun', '2023-07-28'], ['1956-02-28', 234, 'sun', '1956-11-27'], ['1963-07-01', 86, 'fri-sat', '1963-10-29'],
    ['1956-02-16', 173, 'fri-sat', '1956-10-16'], ['1939-08-06', -210, 'sun', '1938-12-05'], ['1998-09-05', 68, 'sat-sun', '1998-12-09'],
    ['2010-09-19', -279, 'sun', '2009-10-29'], ['1982-12-25', 395, 'sat-sun', '1984-06-29'], ['1933-12-02', -379, 'sun', '1932-09-16'],
    ['1901-12-10', 316, 'sun', '1902-12-13'], ['1938-08-09', 55, 'fri-sat', '1938-10-25'], ['2014-06-15', 75, 'sat-sun', '2014-09-26'],
    ['1929-08-10', 129, 'sun', '1930-01-08'], ['2013-09-15', 289, 'sun', '2014-08-18'], ['2029-04-24', -239, 'sat-sun', '2028-05-24'],
    ['1928-12-12', 315, 'sat-sun', '1930-02-26'], ['1909-03-05', 217, 'sun', '1909-11-13'], ['1919-05-22', -198, 'fri-sat', '1918-08-19'],
    ['1921-06-21', 14, 'fri-sat', '1921-07-11'], ['1910-10-27', -259, 'sun', '1909-12-29'], ['1998-04-14', 279, 'sat-sun', '1999-05-10'],
    ['2074-10-06', 249, 'sat-sun', '2075-09-19'], ['1938-02-01', -308, 'sun', '1937-02-06'], ['1915-06-13', -95, 'fri-sat', '1915-01-31'],
  ];
  for (const [date, days, weekend, expected] of numpy) {
    const r = addToDate(D(date), { days }, { businessDays: true, weekend: WEEKENDS[weekend] });
    assert.equal(iso(r.date), expected, `${date} ${days} (${weekend})`);
  }
  // Adding n working days and counting them back gives n, from any weekday.
  for (const weekend of Object.values(WEEKENDS)) {
    for (let start = toDayNumber(D('2024-03-04')); start < toDayNumber(D('2024-03-11')); start += 1) {
      const from = fromDayNumber(start);
      if (weekend.includes(dayOfWeek(from))) continue;
      for (let n = 0; n <= 30; n += 1) {
        const to = addToDate(from, { days: n }, { businessDays: true, weekend }).date;
        assert.equal(countWeekdays(from, to, weekend), n);
        assert.equal(weekend.includes(dayOfWeek(to)), false);
        assert.equal(iso(addToDate(to, { days: -n }, { businessDays: true, weekend }).date), iso(from));
      }
    }
  }
});

test('describeDate gathers the facts about a date', () => {
  const today = D('2026-03-10');
  assert.deepEqual(describeDate(D('1990-07-15'), today), {
    weekday: 0, // Sunday
    dayOfYear: 196,
    daysInYear: 365,
    daysLeft: 169,
    leap: false,
    iso: { year: 1990, week: 28, weekday: 7 },
    fromToday: -13022,
    span: { years: 35, months: 7, days: 23 },
  });
  const xmas = describeDate(D('2026-12-25'), today);
  assert.equal(xmas.weekday, 5); // Friday
  assert.equal(xmas.fromToday, 290);
  assert.deepEqual(xmas.span, { years: 0, months: 9, days: 15 });
  assert.deepEqual(xmas.iso, { year: 2026, week: 52, weekday: 5 });
  assert.deepEqual([xmas.dayOfYear, xmas.daysLeft], [359, 6]);
  const leapDay = describeDate(D('2024-02-29'), today);
  assert.deepEqual([leapDay.dayOfYear, leapDay.daysInYear, leapDay.daysLeft, leapDay.leap], [60, 366, 306, true]);
  const now = describeDate(today, today);
  assert.equal(now.fromToday, 0);
  assert.deepEqual(now.span, { years: 0, months: 0, days: 0 });
  assert.deepEqual([describeDate(D('2024-12-31'), today).daysLeft, describeDate(D('2023-01-01'), today).daysLeft], [0, 364]);
});

test('todayLocal reads the local calendar date, not the UTC one', () => {
  assert.deepEqual(todayLocal(new Date(2026, 11, 19, 23, 59, 59)), { y: 2026, m: 12, d: 19 });
  assert.deepEqual(todayLocal(new Date(2026, 11, 20, 0, 0, 1)), { y: 2026, m: 12, d: 20 });
  assert.deepEqual(todayLocal(new Date(2024, 1, 29, 12)), { y: 2024, m: 2, d: 29 });
});

// --------------------------------------------------------------- browser ----

const ROOT = '#tool-date-calculator';
const NOON = new Date('2026-03-10T12:00:00Z'); // a Tuesday

async function withSite(options, run) {
  const { now = NOON, timezoneId = 'UTC', ...rest } = options;
  const site = await open({ ...rest, contextOptions: { timezoneId, ...(rest.contextOptions || {}) } });
  try {
    if (now) await site.page.clock.setFixedTime(now);
    await site.goto('date-calculator');
    await run(site.page, site);
    assert.deepEqual(site.errors, []);
  } finally {
    await site.close();
  }
}

function driver(page) {
  const view = (name) => page.locator(`${ROOT} [data-view="${name}"]`);
  const out = (name, key) => view(name).locator(`[data-out="${key}"]`);
  return {
    view,
    out,
    text: (name, key) => out(name, key).innerText(),
    mode: (index) => page.locator(`${ROOT} .segmented`).first().locator('label').nth(index).click(),
    date: (name, index = 0) => view(name).locator('input[type="date"]').nth(index),
    amount: (index) => view('add').locator('input[data-number]').nth(index),
    todayButton: (name, index = 0) => view(name).locator('input[type="date"] + button').nth(index),
  };
}

test('between two dates: the main flow', async () => {
  await withSite({}, async (page) => {
    const ui = driver(page);
    // First visit: start is today, the end is empty, and the answer is neutral.
    assert.equal(await ui.date('between', 0).inputValue(), '2026-03-10');
    assert.equal(await ui.date('between', 1).inputValue(), '');
    assert.equal(await ui.text('between', 'value'), '—');
    assert.equal(await ui.text('between', 'label'), 'Choose a start date and an end date.');
    assert.equal(await ui.view('between').locator('[data-facts]').isVisible(), false);

    await ui.date('between', 0).fill('2023-01-31');
    await ui.date('between', 1).fill('2023-02-28');
    assert.equal(await ui.text('between', 'value'), '28 days');
    assert.equal(await ui.text('between', 'label'), 'From Tue, Jan 31, 2023 to Tue, Feb 28, 2023');
    assert.equal(await ui.text('between', 'calendar'), '28 days');
    assert.equal(await ui.text('between', 'weeks'), '4 weeks');
    assert.equal(await ui.text('between', 'workdays'), '20');
    assert.equal(await ui.text('between', 'weekendDays'), '8');
    assert.equal(await ui.text('between', 'hours'), '672');
    assert.equal(await ui.text('between', 'minutes'), '40,320');
    assert.equal(await ui.out('between', 'reversed').isVisible(), false);

    // One day later it becomes a month and a day.
    await ui.date('between', 1).fill('2023-03-01');
    assert.equal(await ui.text('between', 'value'), '29 days');
    assert.equal(await ui.text('between', 'calendar'), '1 month, 1 day');
    assert.equal(await ui.text('between', 'weeks'), '4 weeks, 1 day');

    // Include the end date: one more day everywhere.
    await ui.date('between', 1).fill('2023-02-28');
    await ui.view('between').locator('input[type="checkbox"]').check();
    assert.equal(await ui.text('between', 'value'), '29 days');
    assert.equal(await ui.text('between', 'calendar'), '1 month, 1 day');
    assert.equal(await ui.text('between', 'workdays'), '21');
    assert.match(await ui.text('between', 'label'), /counting both days/);
    await ui.view('between').locator('input[type="checkbox"]').uncheck();
    assert.equal(await ui.text('between', 'value'), '28 days');

    // The same date twice is zero, with correct plurals around it.
    await ui.date('between', 1).fill('2023-01-31');
    assert.equal(await ui.text('between', 'value'), '0 days');
    assert.equal(await ui.text('between', 'calendar'), '0 days');
    await ui.date('between', 1).fill('2023-02-01');
    assert.equal(await ui.text('between', 'value'), '1 day');

    // A long span, with grouping separators.
    await ui.date('between', 0).fill('2021-01-31');
    await ui.date('between', 1).fill('2024-03-01');
    assert.equal(await ui.text('between', 'value'), '1,125 days');
    assert.equal(await ui.text('between', 'calendar'), '3 years, 1 month, 1 day');
    assert.equal(await ui.text('between', 'weeks'), '160 weeks, 5 days');
    assert.equal(await ui.text('between', 'workdays'), '804');
    assert.equal(await ui.text('between', 'weekendDays'), '321');
    assert.equal(await ui.text('between', 'minutes'), '1,620,000');
  });
});

test('between two dates: end before start, swap, weekend choice and Today', async () => {
  await withSite({}, async (page) => {
    const ui = driver(page);
    await ui.date('between', 0).fill('2023-03-01');
    await ui.date('between', 1).fill('2023-01-31');
    // Same magnitude, no minus sign, and it says which date is earlier.
    assert.equal(await ui.text('between', 'value'), '29 days');
    assert.equal(await ui.text('between', 'calendar'), '1 month, 1 day');
    assert.equal(await ui.text('between', 'label'), 'From Tue, Jan 31, 2023 to Wed, Mar 1, 2023');
    assert.equal(await ui.out('between', 'reversed').isVisible(), true);
    assert.doesNotMatch(await ui.view('between').innerText(), /[-−]\s?\d/);

    await ui.view('between').getByRole('button', { name: 'Swap the dates' }).click();
    assert.equal(await ui.date('between', 0).inputValue(), '2023-01-31');
    assert.equal(await ui.date('between', 1).inputValue(), '2023-03-01');
    assert.equal(await ui.text('between', 'value'), '29 days');
    assert.equal(await ui.out('between', 'reversed').isVisible(), false);

    // Friday to Monday is Fri, Sat, Sun.
    await ui.date('between', 0).fill('2024-03-01');
    await ui.date('between', 1).fill('2024-03-04');
    assert.equal(await ui.text('between', 'workdays'), '1');
    assert.equal(await ui.text('between', 'weekendDays'), '2');
    const weekend = ui.view('between').locator('select');
    assert.deepEqual(await weekend.locator('option').allInnerTexts(), ['Saturday and Sunday', 'Friday and Saturday', 'Sunday']);
    await weekend.selectOption('sun');
    assert.equal(await ui.text('between', 'workdays'), '2');
    assert.equal(await ui.text('between', 'weekendDays'), '1');
    await weekend.selectOption('fri-sat');
    assert.equal(await ui.text('between', 'workdays'), '1');
    assert.equal(await ui.text('between', 'weekendDays'), '2');

    // "Today" on each field.
    await ui.todayButton('between', 1).click();
    assert.equal(await ui.date('between', 1).inputValue(), '2026-03-10');
    assert.equal(await ui.text('between', 'value'), '739 days'); // 2024-03-01 → 2026-03-10: 730 + 9
    await ui.todayButton('between', 0).click();
    assert.equal(await ui.date('between', 0).inputValue(), '2026-03-10');
    assert.equal(await ui.text('between', 'value'), '0 days');
  });
});

test('empty, half-typed and impossible input stays neutral', async () => {
  await withSite({}, async (page) => {
    const ui = driver(page);
    const neutral = async (name) => {
      assert.equal(await ui.text(name, 'value'), '—');
      assert.doesNotMatch(await page.locator(ROOT).innerText(), /NaN|undefined|Invalid|null|Infinity/);
    };
    await ui.date('between', 0).fill('2024-01-01');
    await ui.date('between', 1).fill('2024-02-01');
    assert.equal(await ui.text('between', 'value'), '31 days');
    await ui.date('between', 1).fill('');
    await neutral('between');
    await ui.date('between', 0).fill('');
    await neutral('between');
    assert.equal(await ui.view('between').getByRole('button', { name: 'Swap the dates' }).isDisabled(), true);

    // Half a date typed by hand: the browser reports no value yet, and nothing is flagged.
    await ui.date('between', 0).focus();
    await page.keyboard.type('12');
    await neutral('between');
    assert.equal(await ui.date('between', 0).getAttribute('aria-invalid'), null);

    await ui.mode(1);
    await ui.date('add').fill('');
    await neutral('add');
    assert.equal(await ui.text('add', 'label'), 'Choose a date to start from.');
    assert.equal(await ui.view('add').locator('[data-facts]').isVisible(), false);

    await ui.mode(2);
    await ui.date('about').fill('');
    await neutral('about');
    assert.equal(await ui.text('about', 'label'), 'Choose a date.');
    assert.equal(await ui.view('about').locator('dl.stats').isVisible(), false);

    // A value outside the supported years (as browsers without a date picker, or a
    // five-digit year, would send) gets a plain explanation next to the field.
    const box = ui.view('about').locator('input.input');
    const typeRaw = (value) =>
      box.evaluate((el, v) => {
        el.type = 'text';
        el.value = v;
        el.dispatchEvent(new Event('input', { bubbles: true }));
      }, value);
    await typeRaw('10000-01-01');
    await neutral('about');
    assert.equal(await box.getAttribute('aria-invalid'), 'true');
    const errorId = await box.getAttribute('aria-describedby');
    assert.equal(await page.locator(`#${errorId}`).isVisible(), true);
    assert.equal(await page.locator(`#${errorId}`).innerText(), 'Enter a full date with a year between 1 and 9999.');
    for (const bad of ['2024-02-30', '0000-05-05', '31/01/2024', 'tomorrow']) {
      await typeRaw(bad);
      assert.equal(await box.getAttribute('aria-invalid'), 'true', bad);
      await neutral('about');
    }
    await typeRaw('2024-02-29');
    assert.equal(await box.getAttribute('aria-invalid'), null);
    assert.equal(await page.locator(`#${errorId}`).isVisible(), false);
    assert.equal(await ui.text('about', 'value'), 'Thursday');
  });
});

test('add or subtract: clamping, subtraction, working days, bad numbers', async () => {
  await withSite({}, async (page, site) => {
    const ui = driver(page);
    await ui.mode(1);
    // First visit: today plus nothing is today.
    assert.equal(await ui.date('add').inputValue(), '2026-03-10');
    assert.equal(await ui.text('add', 'value'), 'Tuesday, March 10, 2026');

    await ui.date('add').fill('2024-01-31');
    await ui.amount(1).fill('1');
    assert.equal(await ui.text('add', 'value'), 'Thursday, February 29, 2024');
    assert.equal(await ui.text('add', 'isoCode'), '2024-02-29');
    assert.equal(await ui.text('add', 'distance'), '29 days');
    assert.equal(await ui.out('add', 'clamp').isVisible(), true);
    assert.equal(await ui.text('add', 'clamp'), 'That month has no day 31, so the last day of the month is used.');

    // Copy gives the ISO date.
    await site.context.grantPermissions(['clipboard-read', 'clipboard-write']);
    await ui.view('add').getByRole('button', { name: 'Copy the date in ISO format' }).click();
    assert.equal(await page.evaluate(() => navigator.clipboard.readText()), '2024-02-29');
    await ui.view('add').getByRole('button', { name: 'Copy', exact: true }).click();
    assert.equal(await page.evaluate(() => navigator.clipboard.readText()), 'Thursday, February 29, 2024');

    // No clamping, no hint.
    await ui.date('add').fill('2024-01-15');
    assert.equal(await ui.text('add', 'value'), 'Thursday, February 15, 2024');
    assert.equal(await ui.out('add', 'clamp').isVisible(), false);

    // Subtract.
    await ui.date('add').fill('2024-03-31');
    await ui.view('add').locator('.segmented label').nth(1).click();
    assert.equal(await ui.text('add', 'value'), 'Thursday, February 29, 2024');
    assert.equal(await ui.out('add', 'clamp').isVisible(), true);
    await ui.amount(0).fill('1');
    await ui.amount(2).fill('2');
    await ui.amount(3).fill('3');
    // 2024-03-31 − 1 year 1 month = 2023-02-28, − 2 weeks 3 days = 2023-02-11.
    assert.equal(await ui.text('add', 'isoCode'), '2023-02-11');
    assert.equal(await ui.text('add', 'value'), 'Saturday, February 11, 2023');
    await ui.view('add').locator('.segmented label').nth(0).click();
    // 2024-03-31 + 1 year 1 month = 2025-04-30, + 17 days = 2025-05-17.
    assert.equal(await ui.text('add', 'isoCode'), '2025-05-17');

    // Reset empties the four boxes.
    await ui.view('add').getByRole('button', { name: 'Reset' }).click();
    assert.deepEqual(await ui.view('add').locator('input[data-number]').evaluateAll((els) => els.map((el) => el.value)), ['', '', '', '']);
    assert.equal(await ui.text('add', 'isoCode'), '2024-03-31');

    // Working days: Friday + 1 is Monday; the weekend choice appears and matters.
    await ui.date('add').fill('2024-03-01');
    await ui.amount(3).fill('1');
    assert.equal(await ui.text('add', 'isoCode'), '2024-03-02');
    assert.equal(await ui.view('add').locator('select').isVisible(), false);
    await ui.view('add').locator('input[type="checkbox"]').check();
    assert.equal(await ui.text('add', 'isoCode'), '2024-03-04');
    assert.equal(await ui.text('add', 'value'), 'Monday, March 4, 2024');
    assert.equal(await ui.view('add').locator('select').isVisible(), true);
    await ui.view('add').locator('select').selectOption('sun');
    assert.equal(await ui.text('add', 'isoCode'), '2024-03-02');
    await ui.view('add').locator('select').selectOption('sat-sun');
    await ui.amount(3).fill('10');
    assert.equal(await ui.text('add', 'isoCode'), '2024-03-15');
    await ui.view('add').locator('input[type="checkbox"]').uncheck();
    assert.equal(await ui.text('add', 'isoCode'), '2024-03-11');

    // Not a whole number: say so by the field, show no made-up date.
    for (const bad of ['1.5', 'abc', '1,5', '--3']) {
      await ui.amount(3).fill(bad);
      assert.equal(await ui.text('add', 'value'), '—', bad);
      assert.equal(await ui.amount(3).getAttribute('aria-invalid'), 'true', bad);
      const id = await ui.amount(3).getAttribute('aria-describedby');
      assert.equal(await page.locator(`#${id}`).innerText(), 'Use whole numbers, such as 3 or 12.');
    }
    await ui.amount(3).fill('٣'); // Arabic-Indic three
    assert.equal(await ui.amount(3).getAttribute('aria-invalid'), null);
    assert.equal(await ui.text('add', 'isoCode'), '2024-03-04');
    await ui.amount(3).fill('1,000');
    assert.equal(await ui.text('add', 'isoCode'), '2026-11-26'); // Python: date(2024,3,1) + timedelta(1000)

    // Past the year 9999: a clear message, not a broken date.
    await ui.amount(3).fill('');
    await ui.amount(0).fill('9000');
    assert.equal(await ui.text('add', 'value'), '—');
    assert.equal(await ui.out('add', 'problem').isVisible(), true);
    assert.match(await ui.text('add', 'problem'), /outside the years 1 to 9999/);
    await ui.amount(0).fill('999999999999');
    assert.equal(await ui.out('add', 'problem').isVisible(), true);
    await ui.amount(0).fill('7975');
    assert.equal(await ui.out('add', 'problem').isVisible(), false);
    assert.equal(await ui.text('add', 'isoCode'), '9999-03-01');
    assert.doesNotMatch(await page.locator(ROOT).innerText(), /NaN|undefined|Invalid/);
  });
});

test('about a date: weekday, ISO week, day of year, leap year, distance from today', async () => {
  await withSite({}, async (page) => {
    const ui = driver(page);
    await ui.mode(2);
    const stat = (key) => ui.out('about', key);
    const labelOf = (key) => stat(key).locator('..').locator('dt').innerText();

    // First visit: today.
    assert.equal(await ui.date('about').inputValue(), '2026-03-10');
    assert.equal(await ui.text('about', 'value'), 'Tuesday');
    assert.equal(await ui.text('about', 'label'), 'March 10, 2026');
    assert.equal(await ui.text('about', 'relative'), 'today');
    assert.equal(await ui.view('about').locator('[data-row="span"]').isVisible(), false);
    assert.equal(await stat('dayOfYear').innerText(), '69');
    assert.equal(await stat('isoWeek').innerText(), '11');

    await ui.date('about').fill('2021-01-01');
    assert.equal(await ui.text('about', 'value'), 'Friday');
    assert.equal(await ui.text('about', 'label'), 'January 1, 2021');
    assert.equal(await stat('isoWeek').innerText(), '53');
    assert.equal(await labelOf('isoWeek'), 'ISO week of 2020');
    assert.equal(await stat('dayOfYear').innerText(), '1');
    assert.equal(await stat('daysLeft').innerText(), '364');
    assert.equal(await stat('leap').innerText(), 'No');
    assert.equal(await ui.text('about', 'relative'), '1,894 days ago'); // Python: (date(2026,3,10) - date(2021,1,1)).days
    assert.equal(await ui.view('about').locator('[data-row="span"] dt').innerText(), 'Time since then (age)');
    assert.equal(await ui.text('about', 'span'), '5 years, 2 months, 9 days');

    await ui.date('about').fill('2024-12-30');
    assert.equal(await ui.text('about', 'value'), 'Monday');
    assert.equal(await stat('isoWeek').innerText(), '1');
    assert.equal(await labelOf('isoWeek'), 'ISO week of 2025');
    assert.equal(await stat('dayOfYear').innerText(), '365');
    assert.equal(await stat('daysLeft').innerText(), '1');
    assert.equal(await stat('leap').innerText(), 'Yes');

    // A birthday: age in years, months and days.
    await ui.date('about').fill('1990-07-15');
    assert.equal(await ui.text('about', 'value'), 'Sunday');
    assert.equal(await ui.text('about', 'span'), '35 years, 7 months, 23 days');
    assert.equal(await ui.text('about', 'relative'), '13,022 days ago');

    // The future.
    await ui.date('about').fill('2026-12-25');
    assert.equal(await ui.text('about', 'value'), 'Friday');
    assert.equal(await ui.text('about', 'relative'), 'in 290 days');
    assert.equal(await ui.view('about').locator('[data-row="span"] dt').innerText(), 'Time until then');
    assert.equal(await ui.text('about', 'span'), '9 months, 15 days');
    await ui.date('about').fill('2026-03-11');
    assert.equal(await ui.text('about', 'relative'), 'tomorrow');
    assert.equal(await ui.text('about', 'span'), '1 day');
    await ui.date('about').fill('2026-03-09');
    assert.equal(await ui.text('about', 'relative'), 'yesterday');

    // The ends of the supported range, and centuries that are not leap years.
    await ui.date('about').fill('0001-01-01');
    assert.equal(await ui.text('about', 'value'), 'Monday');
    assert.equal(await ui.text('about', 'label'), 'January 1, 1');
    await ui.date('about').fill('9999-12-31');
    assert.equal(await ui.text('about', 'value'), 'Friday');
    assert.equal(await stat('daysLeft').innerText(), '0');
    await ui.date('about').fill('1900-03-01');
    assert.equal(await stat('leap').innerText(), 'No');
    assert.equal(await stat('dayOfYear').innerText(), '60');
    await ui.date('about').fill('2000-03-01');
    assert.equal(await stat('leap').innerText(), 'Yes');
    assert.equal(await stat('dayOfYear').innerText(), '61');
    await ui.todayButton('about').click();
    assert.equal(await ui.date('about').inputValue(), '2026-03-10');
  });
});

test('time zones and daylight saving time never shift a date', async () => {
  // At 2026-03-10T11:30Z it is already the 11th on Kiritimati and still the 9th at UTC−12.
  const zones = [
    ['Pacific/Kiritimati', '2026-03-11'],
    ['Etc/GMT+12', '2026-03-09'],
    ['America/Sao_Paulo', '2026-03-10'], // had no midnight on 2018-11-04 (clocks jumped 00:00 → 01:00)
    ['Pacific/Apia', '2026-03-11'], // skipped 2011-12-30 altogether
    ['America/Los_Angeles', '2026-03-10'],
    ['Asia/Kolkata', '2026-03-10'],
  ];
  for (const [timezoneId, localToday] of zones) {
    await withSite({ timezoneId, now: new Date('2026-03-10T11:30:00Z') }, async (page) => {
      const ui = driver(page);
      assert.equal(await ui.date('between', 0).inputValue(), localToday, `today in ${timezoneId}`);
      await ui.date('between', 0).fill('2018-11-03');
      await ui.date('between', 1).fill('2018-11-05');
      assert.equal(await ui.text('between', 'value'), '2 days', timezoneId);
      assert.equal(await ui.text('between', 'hours'), '48', timezoneId);
      assert.equal(await ui.text('between', 'label'), 'From Sat, Nov 3, 2018 to Mon, Nov 5, 2018', timezoneId);
      await ui.date('between', 0).fill('2026-03-07'); // across the US spring-forward night
      await ui.date('between', 1).fill('2026-03-09');
      assert.equal(await ui.text('between', 'value'), '2 days', timezoneId);
      await ui.todayButton('between', 1).click();
      assert.equal(await ui.date('between', 1).inputValue(), localToday, timezoneId);

      await ui.mode(1);
      await ui.date('add').fill('2018-11-03');
      await ui.amount(3).fill('1');
      assert.equal(await ui.text('add', 'isoCode'), '2018-11-04', timezoneId);
      assert.equal(await ui.text('add', 'value'), 'Sunday, November 4, 2018', timezoneId);
      await ui.date('add').fill('2011-12-29');
      assert.equal(await ui.text('add', 'value'), 'Friday, December 30, 2011', timezoneId);

      await ui.mode(2);
      assert.equal(await ui.date('about').inputValue(), localToday, timezoneId);
      assert.equal(await ui.text('about', 'relative'), 'today', timezoneId);
      await ui.date('about').fill('2011-12-30');
      assert.equal(await ui.text('about', 'value'), 'Friday', timezoneId);
      assert.equal(await ui.text('about', 'label'), 'December 30, 2011', timezoneId);
      await ui.date('about').fill('2018-11-04');
      assert.equal(await ui.text('about', 'value'), 'Sunday', timezoneId);
      assert.equal(await ui.out('about', 'dayOfYear').innerText(), '308', timezoneId);
    });
  }
});

test('"today" moves on at midnight while the page stays open', async () => {
  const site = await open({ contextOptions: { timezoneId: 'UTC' } });
  try {
    await site.page.clock.install({ time: new Date('2026-03-10T23:59:40Z') });
    await site.goto('date-calculator');
    const ui = driver(site.page);
    await ui.mode(2);
    assert.equal(await ui.date('about').inputValue(), '2026-03-10');
    assert.equal(await ui.text('about', 'relative'), 'today');
    await site.page.clock.fastForward(60_000);
    await site.page.waitForFunction((sel) => document.querySelector(sel)?.textContent === 'yesterday', `${ROOT} [data-view="about"] [data-out="relative"]`);
    await ui.todayButton('about').click();
    assert.equal(await ui.date('about').inputValue(), '2026-03-11');
    assert.deepEqual(site.errors, []);
  } finally {
    await site.close();
  }
});

test('mode and inputs survive a reload and a language switch', async () => {
  await withSite({}, async (page, site) => {
    const ui = driver(page);
    await ui.date('between', 0).fill('2021-01-31');
    await ui.date('between', 1).fill('2024-03-01');
    await ui.view('between').locator('input[type="checkbox"]').check();
    await ui.view('between').locator('select').selectOption('fri-sat');
    await ui.mode(2);
    await ui.date('about').fill('1990-07-15');
    await ui.mode(1);
    await ui.date('add').fill('2024-01-31');
    await ui.view('add').locator('.segmented label').nth(1).click();
    await ui.amount(1).fill('2');
    await ui.amount(3).fill('5');
    await ui.view('add').locator('input[type="checkbox"]').check();
    assert.equal(await ui.text('add', 'isoCode'), '2023-11-23'); // 30 Nov 2023 (Thursday), 5 working days back with Fri+Sat off

    const check = async (lang) => {
      // Still on "add or subtract", with everything as it was left.
      assert.equal(await ui.view('add').isVisible(), true, lang);
      assert.equal(await ui.view('between').isVisible(), false, lang);
      assert.equal(await ui.date('add').inputValue(), '2024-01-31', lang);
      assert.deepEqual(await ui.view('add').locator('input[data-number]').evaluateAll((els) => els.map((el) => el.value)), ['', '2', '', '5'], lang);
      assert.equal(await ui.view('add').locator('input[type="checkbox"]').isChecked(), true, lang);
      assert.equal(await ui.view('add').locator('.segmented input').nth(1).isChecked(), true, lang);
      assert.equal(await ui.view('add').locator('select').inputValue(), 'fri-sat', lang);
      assert.equal(await ui.text('add', 'isoCode'), '2023-11-23', lang);
      assert.equal(await ui.date('between', 0).inputValue(), '2021-01-31', lang);
      assert.equal(await ui.date('between', 1).inputValue(), '2024-03-01', lang);
      assert.equal(await ui.view('between').locator('input[type="checkbox"]').isChecked(), true, lang);
      assert.equal(await ui.date('about').inputValue(), '1990-07-15', lang);
    };

    await page.reload();
    await page.waitForSelector(`${ROOT} [data-view="add"]`);
    await check('en after reload');

    await page.selectOption('#lang-select', 'ja');
    await page.waitForFunction(() => document.documentElement.lang === 'ja' && document.querySelector('#tool-date-calculator [data-view="add"]'));
    await check('ja');
    assert.equal(await ui.text('add', 'value'), '2023年11月23日木曜日');
    assert.equal(await ui.text('add', 'label'), '計算結果の日付');

    await page.selectOption('#lang-select', 'de');
    await page.waitForFunction(() => document.documentElement.lang === 'de' && document.querySelector('#tool-date-calculator [data-view="add"]'));
    await check('de');
    assert.equal(await ui.text('add', 'value'), 'Donnerstag, 23. November 2023');
    await ui.mode(0);
    assert.equal(await ui.text('between', 'value'), '1.126 Tage'); // end date included
    assert.equal(await ui.text('between', 'calendar'), '3 Jahre, 1 Monat und 2 Tage');
    // German reads "1.000" as a thousand.
    await ui.mode(1);
    await ui.view('add').locator('input[type="checkbox"]').uncheck();
    await ui.amount(1).fill('');
    await ui.amount(3).fill('1.000');
    assert.equal(await ui.text('add', 'isoCode'), '2021-05-06'); // Python: date(2024,1,31) - timedelta(1000)
  });
});

test('every language mounts cleanly at 320 px with nothing scrolling sideways', async () => {
  const site = await open({ viewport: { width: 320, height: 640 }, contextOptions: { timezoneId: 'UTC' } });
  try {
    await site.page.clock.setFixedTime(NOON);
    // Fill in long answers once; they are remembered for every language.
    await site.goto('date-calculator');
    let ui = driver(site.page);
    await ui.date('between', 0).fill('1001-01-31');
    await ui.date('between', 1).fill('9999-12-30');
    await ui.view('between').locator('input[type="checkbox"]').check();
    await ui.mode(1);
    await ui.date('add').fill('2024-01-31');
    await ui.amount(0).fill('1');
    await ui.amount(1).fill('1');
    await ui.amount(3).fill('10');
    await ui.view('add').locator('input[type="checkbox"]').check();
    await ui.mode(2);
    await ui.date('about').fill('1961-09-27');
    await ui.mode(0);

    for (const lang of LANG_CODES) {
      await site.goto('date-calculator', { lang });
      const page = site.page;
      ui = driver(page);
      assert.equal(await page.evaluate(() => document.documentElement.dir), lang === 'ar' ? 'rtl' : 'ltr', lang);
      for (const [index, name] of [
        [0, 'between'],
        [1, 'add'],
        [2, 'about'],
      ]) {
        await ui.mode(index);
        assert.equal(await ui.view(name).isVisible(), true, `${lang} ${name}`);
        const value = await ui.text(name, 'value');
        assert.ok(value && value !== '—', `${lang} ${name} shows an answer`);
        const widths = await page.evaluate(() => [document.documentElement.scrollWidth, window.innerWidth]);
        assert.ok(widths[0] <= widths[1], `${lang} ${name}: page is ${widths[0]}px wide in a ${widths[1]}px window`);
        // Nothing sticks out of its panel either.
        const overflow = await ui.view(name).evaluate((el) => {
          const limit = el.getBoundingClientRect();
          return [...el.querySelectorAll('*')].filter((node) => {
            const r = node.getBoundingClientRect();
            return r.width > 0 && (r.left < limit.left - 1 || r.right > limit.right + 1);
          }).length;
        });
        assert.equal(overflow, 0, `${lang} ${name}: elements outside the view`);
        const text = await page.locator(ROOT).innerText();
        assert.doesNotMatch(text, /NaN|undefined|Invalid|\{\w+\}/, `${lang} ${name}`);
      }
      // Numbers stay in Latin digits in every language, so they can be typed back.
      await ui.mode(0);
      assert.match(await ui.text('between', 'value'), /3[.,\s\u00a0\u202f]?2[.,\s\u00a0\u202f]?86[.,\s\u00a0\u202f]?[0-9]{3}/, lang);
      // Every string of the tool is translated: nothing falls back to the English text.
      if (lang !== 'en') {
        const labels = await page.locator(`${ROOT} label, ${ROOT} dt, ${ROOT} .note`).allInnerTexts();
        for (const english of ['Start date', 'End date', 'Today', 'Weekend', 'Working days', 'Hours', 'Leap year', 'Years', 'Months', 'Weeks', 'Days']) {
          assert.equal(labels.includes(english), false, `${lang} still shows "${english}"`);
        }
      }
      assert.deepEqual(site.errors, [], lang);
    }
  } finally {
    await site.close();
  }
});

test('localised answers: German, Japanese, French, Arabic and Hindi', async () => {
  // French puts no-break spaces inside numbers and before units; compare with plain ones.
  const plain = (text) => text.replace(/[\u00a0\u202f]/g, ' ');
  const expectations = {
    // 2021-01-31 → 2024-03-01, and 2024-01-31 + 1 month.
    de: { days: '1.125 Tage', calendar: '3 Jahre, 1 Monat und 1 Tag', added: 'Donnerstag, 29. Februar 2024', weekday: 'Donnerstag' },
    ja: { days: '1,125 日', calendar: '3 年 1 か月 1 日', added: '2024年2月29日木曜日', weekday: '木曜日' },
    fr: { days: '1 125 jours', calendar: '3 ans, 1 mois et 1 jour', added: 'Jeudi 29 février 2024', weekday: 'Jeudi' },
    ar: { days: '1,125 يومًا', calendar: null, added: 'الخميس، 29 فبراير 2024', weekday: 'الخميس' },
    hi: { days: '1,125 दिन', calendar: null, added: 'गुरुवार, 29 फ़रवरी 2024', weekday: 'गुरुवार' },
  };
  for (const [lang, expected] of Object.entries(expectations)) {
    await withSite({ lang }, async (page) => {
      const ui = driver(page);
      await ui.date('between', 0).fill('2021-01-31');
      await ui.date('between', 1).fill('2024-03-01');
      assert.equal(plain(await ui.text('between', 'value')), expected.days, lang);
      if (expected.calendar) assert.equal(plain(await ui.text('between', 'calendar')), expected.calendar, lang);
      assert.equal(await ui.text('between', 'workdays'), '804', lang);
      await ui.mode(1);
      await ui.date('add').fill('2024-01-31');
      await ui.amount(1).fill('1');
      assert.equal(await ui.text('add', 'value'), expected.added, lang);
      assert.equal(await ui.text('add', 'isoCode'), '2024-02-29', lang);
      // The ISO date reads left to right even on a right-to-left page.
      assert.equal(await ui.out('add', 'isoCode').evaluate((el) => getComputedStyle(el).direction), 'ltr', lang);
      await ui.mode(2);
      await ui.date('about').fill('2024-02-29');
      assert.equal(await ui.text('about', 'value'), expected.weekday, lang);
      assert.equal(await ui.out('about', 'isoWeek').innerText(), '9', lang);
    });
  }
});

test('accessible: labelled controls, big enough targets, results announced', async () => {
  await withSite({ viewport: { width: 360, height: 740 } }, async (page) => {
    const ui = driver(page);
    for (const index of [0, 1, 2]) {
      await ui.mode(index);
      if (index === 1) await ui.view('add').locator('input[type="checkbox"]').check();
      const problems = await page.locator(ROOT).evaluate((root) => {
        const found = [];
        const visible = (el) => el.getClientRects().length > 0 && getComputedStyle(el).visibility !== 'hidden';
        for (const el of root.querySelectorAll('input, select, textarea, button')) {
          if (!visible(el) && !el.classList.contains('segmented__input')) continue;
          const named = (el.labels && el.labels.length > 0) || el.getAttribute('aria-label') || (el.tagName === 'BUTTON' && el.textContent.trim());
          if (!named) found.push(`no label: ${el.outerHTML.slice(0, 80)}`);
        }
        for (const el of root.querySelectorAll('.btn, .input, .select, .check')) {
          if (!visible(el)) continue;
          const r = el.getBoundingClientRect();
          if (r.height < 43.5) found.push(`short target (${r.height}px): ${el.outerHTML.slice(0, 80)}`);
        }
        return found;
      });
      assert.deepEqual(problems, [], `mode ${index}`);
    }
    // The Today button says which date it sets.
    const describedBy = await ui.todayButton('between', 1).getAttribute('aria-describedby');
    assert.equal(await page.locator(`#${describedBy}`).innerText(), 'End date');

    // One status region; it speaks after typing pauses, for the view on screen only.
    await ui.mode(0);
    const status = page.locator(`${ROOT} [role="status"]`);
    assert.equal(await status.count(), 1);
    assert.equal(await status.innerText(), '');
    await ui.date('between', 0).fill('2023-01-31');
    await ui.date('between', 1).fill('2023-03-01');
    await page.waitForFunction((sel) => /29 days/.test(document.querySelector(sel).textContent), `${ROOT} [role="status"]`);
    assert.match(await status.innerText(), /From Tue, Jan 31, 2023 to Wed, Mar 1, 2023\s+29 days/);

    // Keyboard only: tab from the start date to its Today button and press it.
    await ui.date('between', 0).fill('2000-01-01');
    await ui.todayButton('between', 0).focus();
    await page.keyboard.press('Enter');
    assert.equal(await ui.date('between', 0).inputValue(), '2026-03-10');
    // Arrow keys move between the three modes.
    await page.locator(`${ROOT} .segmented`).first().locator('input').first().focus();
    await page.keyboard.press('ArrowRight');
    assert.equal(await ui.view('add').isVisible(), true);
    await page.keyboard.press('ArrowRight');
    assert.equal(await ui.view('about').isVisible(), true);
  });
});

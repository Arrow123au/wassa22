import { test } from 'node:test';
import assert from 'node:assert/strict';
import { open, LANG_CODES } from './helpers.mjs';
import {
  CITIES,
  DEFAULT_CITY_IDS,
  resolveZone,
  zoneOffset,
  zoneParts,
  wallToInstant,
  dayDelta,
  formatOffset,
  parseDate,
  parseTime,
  hourKind,
  meetingRows,
  hourRanges,
  normalize,
  searchPlaces,
} from '../tools/world-clock/tool.js';

const iso = (ms) => new Date(ms).toISOString().replace('.000Z', 'Z');
const at = (zone, year, month, day, hour, minute, options) => wallToInstant(zone, { year, month, day, hour, minute }, options);
const ids = (query, lang) => searchPlaces(query, lang).map((p) => p.id);

// ------------------------------------------------------------ pure logic ----

test('city list: 70-100 cities, ten names each, zones this runtime knows', () => {
  assert.ok(CITIES.length >= 70 && CITIES.length <= 100, `${CITIES.length} cities`);
  assert.equal(new Set(CITIES.map((c) => c.id)).size, CITIES.length, 'ids are unique');
  for (const city of CITIES) {
    assert.deepEqual(Object.keys(city.names), LANG_CODES, `${city.id} has a name per language`);
    for (const lang of LANG_CODES) assert.ok(city.names[lang] && city.names[lang].trim() === city.names[lang], `${city.id}.${lang}`);
    assert.ok(resolveZone(city.zone), `${city.id}: ${city.zone} is a known zone`);
    assert.match(city.country, /^([A-Z]{2})?$/);
  }
  for (const id of DEFAULT_CITY_IDS) assert.ok(CITIES.some((c) => c.id === id));
  const byId = Object.fromEntries(CITIES.map((c) => [c.id, c]));
  assert.equal(byId.tokyo.names.zh, '东京');
  assert.equal(byId.tokyo.names.ko, '도쿄');
  assert.equal(byId.tokyo.names.ar, 'طوكيو');
  assert.equal(byId.tokyo.names.hi, 'टोक्यो');
  assert.equal(byId.london.names.fr, 'Londres');
  assert.equal(byId.cairo.names.ar, 'القاهرة');
  assert.equal(byId.kathmandu.zone, 'Asia/Kathmandu');
});

test('cities cover every inhabited UTC offset, including :30 and :45', () => {
  // Standard and summer offsets in use around the world (minutes east of UTC).
  const inhabited = [-660, -600, -570, -540, -480, -420, -360, -300, -240, -210, -180, -120, -60, 0, 60, 120, 180, 210, 240, 270, 300, 330, 345, 360, 390, 420, 480, 525, 540, 570, 600, 630, 660, 720, 765, 780, 840];
  const seen = new Set();
  for (const city of CITIES) {
    seen.add(zoneOffset(city.zone, Date.UTC(2026, 0, 15, 12)));
    seen.add(zoneOffset(city.zone, Date.UTC(2026, 6, 15, 12)));
  }
  for (const offset of inhabited) assert.ok(seen.has(offset), `no city at ${formatOffset(offset)}`);
});

test('zoneOffset matches published offsets', () => {
  const jan = Date.UTC(2026, 0, 15, 12);
  const jul = Date.UTC(2026, 6, 15, 12);
  const cases = [
    ['Asia/Kolkata', jan, 330],
    ['Asia/Kathmandu', jan, 345],
    ['Asia/Tehran', jul, 210], // Iran stopped changing its clocks in 2022
    ['Asia/Kabul', jan, 270],
    ['Asia/Yangon', jan, 390],
    ['Australia/Eucla', jan, 525],
    ['Australia/Adelaide', jan, 630], // summer time in January
    ['Australia/Adelaide', jul, 570],
    ['Australia/Lord_Howe', jan, 660], // a half-hour summer shift
    ['Australia/Lord_Howe', jul, 630],
    ['America/St_Johns', jan, -210],
    ['America/St_Johns', jul, -150],
    ['Pacific/Chatham', jan, 825],
    ['Pacific/Chatham', jul, 765],
    ['Pacific/Marquesas', jan, -570],
    ['Pacific/Kiritimati', jan, 840],
    ['Pacific/Pago_Pago', jan, -660],
    ['America/New_York', jan, -300],
    ['America/New_York', jul, -240],
    ['America/Phoenix', jul, -420], // Arizona keeps standard time
    ['Europe/London', jul, 60],
    ['UTC', jul, 0],
  ];
  for (const [zone, ms, expected] of cases) assert.equal(zoneOffset(zone, ms), expected, `${zone} at ${iso(ms)}`);
  assert.deepEqual(zoneParts('Asia/Tokyo', Date.UTC(2026, 11, 31, 15, 0, 5)), { year: 2027, month: 1, day: 1, hour: 0, minute: 0, second: 5 });
});

test('wallToInstant converts ordinary times, past and future', () => {
  // The Tokyo 2020 opening ceremony began at 20:00 JST on 23 July 2021 = 11:00 UTC.
  assert.equal(iso(at('Asia/Tokyo', 2021, 7, 23, 20, 0).epochMs), '2021-07-23T11:00:00Z');
  assert.equal(at('Asia/Tokyo', 2021, 7, 23, 20, 0).kind, 'exact');
  // Apollo 11 landed at 20:17 UTC on 20 July 1969 = 16:17 EDT in Houston's neighbour, New York.
  assert.equal(iso(at('America/New_York', 1969, 7, 20, 16, 17).epochMs), '1969-07-20T20:17:00Z');
  assert.equal(iso(at('Asia/Kolkata', 2026, 1, 15, 12, 0).epochMs), '2026-01-15T06:30:00Z');
  assert.equal(iso(at('Asia/Kathmandu', 2026, 1, 15, 12, 0).epochMs), '2026-01-15T06:15:00Z');
  assert.equal(iso(at('Pacific/Chatham', 2026, 7, 15, 12, 0).epochMs), '2026-07-14T23:15:00Z');
  assert.equal(iso(at('Pacific/Chatham', 2026, 1, 15, 12, 0).epochMs), '2026-01-14T22:15:00Z');
  assert.equal(iso(at('America/St_Johns', 2026, 1, 15, 12, 0).epochMs), '2026-01-15T15:30:00Z');
  // Moscow kept UTC+4 all year from 2011 until October 2014, then moved to UTC+3.
  assert.equal(iso(at('Europe/Moscow', 2012, 7, 1, 12, 0).epochMs), '2012-07-01T08:00:00Z');
  assert.equal(iso(at('Europe/Moscow', 2015, 7, 1, 12, 0).epochMs), '2015-07-01T09:00:00Z');
  // Either side of the US change on 10 March 2024 (02:00 EST -> 03:00 EDT).
  assert.equal(iso(at('America/New_York', 2024, 3, 10, 1, 59).epochMs), '2024-03-10T06:59:00Z');
  assert.equal(iso(at('America/New_York', 2024, 3, 10, 3, 0).epochMs), '2024-03-10T07:00:00Z');
  // A date far ahead still follows today's rules: British Summer Time in July.
  assert.equal(iso(at('Europe/London', 2090, 7, 1, 12, 0).epochMs), '2090-07-01T11:00:00Z');
  // Round trip for every city at an arbitrary moment.
  const moment = Date.UTC(2031, 4, 9, 3, 47);
  for (const city of CITIES) assert.equal(wallToInstant(city.zone, zoneParts(city.zone, moment)).epochMs, moment, city.id);
});

test('wallToInstant: a skipped time moves forward by the length of the gap', () => {
  const ny = at('America/New_York', 2024, 3, 10, 2, 30);
  assert.equal(ny.kind, 'gap');
  assert.equal(iso(ny.epochMs), '2024-03-10T07:30:00Z'); // 03:30 EDT
  assert.deepEqual([ny.wall.hour, ny.wall.minute], [3, 30]);

  const london = at('Europe/London', 2025, 3, 30, 1, 30);
  assert.equal(london.kind, 'gap');
  assert.equal(iso(london.epochMs), '2025-03-30T01:30:00Z'); // 02:30 BST

  // Lord Howe Island moves its clocks by half an hour: 02:00 -> 02:30.
  const lordHowe = at('Australia/Lord_Howe', 2024, 10, 6, 2, 15);
  assert.equal(lordHowe.kind, 'gap');
  assert.equal(iso(lordHowe.epochMs), '2024-10-05T15:45:00Z');
  assert.deepEqual([lordHowe.wall.hour, lordHowe.wall.minute], [2, 45]);

  // Samoa skipped the whole of 30 December 2011 when it crossed the date line.
  const apia = at('Pacific/Apia', 2011, 12, 30, 12, 0);
  assert.equal(apia.kind, 'gap');
  assert.deepEqual([apia.wall.month, apia.wall.day, apia.wall.hour], [12, 31, 12]);
});

test('wallToInstant: a repeated time means the first one unless asked for the later', () => {
  const first = at('America/New_York', 2024, 11, 3, 1, 30);
  assert.equal(first.kind, 'overlap');
  assert.equal(iso(first.epochMs), '2024-11-03T05:30:00Z'); // 01:30 EDT, UTC-4
  assert.equal(iso(first.later), '2024-11-03T06:30:00Z');
  const second = at('America/New_York', 2024, 11, 3, 1, 30, { prefer: 'later' });
  assert.equal(iso(second.epochMs), '2024-11-03T06:30:00Z'); // 01:30 EST, UTC-5
  assert.equal(zoneOffset('America/New_York', first.epochMs), -240);
  assert.equal(zoneOffset('America/New_York', second.epochMs), -300);

  const london = at('Europe/London', 2025, 10, 26, 1, 30);
  assert.equal(london.kind, 'overlap');
  assert.deepEqual([iso(london.earlier), iso(london.later)], ['2025-10-26T00:30:00Z', '2025-10-26T01:30:00Z']);
  // 02:00 that night happens once.
  assert.equal(at('Europe/London', 2025, 10, 26, 2, 0).kind, 'exact');
});

test('formatOffset, dayDelta, parseDate, parseTime, hourKind', () => {
  assert.equal(formatOffset(330), 'UTC+5:30');
  assert.equal(formatOffset(345), 'UTC+5:45');
  assert.equal(formatOffset(-210), 'UTC\u22123:30');
  assert.equal(formatOffset(-480), 'UTC\u22128');
  assert.equal(formatOffset(0), 'UTC+0');
  assert.equal(formatOffset(840), 'UTC+14');
  assert.equal(formatOffset(19 + 32 / 60), 'UTC+0:19:32'); // Amsterdam before 1937

  assert.equal(dayDelta({ year: 2027, month: 1, day: 1 }, { year: 2026, month: 12, day: 31 }), 1);
  assert.equal(dayDelta({ year: 2024, month: 2, day: 28 }, { year: 2024, month: 3, day: 1 }), -2);

  assert.deepEqual(parseDate('2026-12-19'), { year: 2026, month: 12, day: 19 });
  assert.deepEqual(parseDate('2026/2/3'), { year: 2026, month: 2, day: 3 });
  assert.deepEqual(parseDate('2024-02-29'), { year: 2024, month: 2, day: 29 });
  for (const bad of ['', '2026-02-30', '2025-02-29', '2026-13-01', '2026-00-10', '19/12/2026', 'tomorrow', null]) assert.equal(parseDate(bad), null, String(bad));

  assert.deepEqual(parseTime('09:30'), { hour: 9, minute: 30 });
  assert.deepEqual(parseTime('9:05'), { hour: 9, minute: 5 });
  assert.deepEqual(parseTime('23:59:59'), { hour: 23, minute: 59 });
  assert.deepEqual(parseTime('00:00'), { hour: 0, minute: 0 });
  for (const bad of ['', '24:00', '12:60', '9', 'noon', undefined]) assert.equal(parseTime(bad), null, String(bad));

  assert.equal(hourKind(9 * 60), 'work');
  assert.equal(hourKind(17 * 60), 'work');
  assert.equal(hourKind(17 * 60 + 30), 'awake'); // runs past 18:00
  assert.equal(hourKind(8 * 60), 'awake');
  assert.equal(hourKind(21 * 60), 'awake');
  assert.equal(hourKind(21 * 60 + 15), 'asleep'); // runs past 22:00
  assert.equal(hourKind(7 * 60 + 45), 'asleep');
  assert.equal(hourKind(0), 'asleep');
});

test('meetingRows lines up the hours of a day across zones', () => {
  const day = { year: 2026, month: 1, day: 15 };
  const rows = meetingRows('Europe/London', day, ['Europe/London', 'America/New_York', 'Asia/Kolkata', 'Asia/Tokyo']);
  assert.equal(rows.length, 24);
  assert.equal(iso(rows[0].epochMs), '2026-01-15T00:00:00Z');
  // 14:00 in London is 09:00 in New York, 19:30 in India, 23:00 in Tokyo.
  assert.deepEqual(
    rows[14].cells.map((c) => [c.hour, c.minute, c.kind, c.dayDelta]),
    [
      [14, 0, 'work', 0],
      [9, 0, 'work', 0],
      [19, 30, 'awake', 0],
      [23, 0, 'asleep', 0],
    ],
  );
  assert.equal(rows[14].allWork, false);
  assert.equal(rows[14].allAwake, false);
  // 20:00 in London is already tomorrow in Tokyo; midnight in London is yesterday evening in New York.
  assert.equal(rows[20].cells[3].dayDelta, 1);
  assert.equal(rows[0].cells[1].dayDelta, -1);

  // London and New York share working hours from 14:00 to 18:00 London time.
  const two = meetingRows('Europe/London', day, ['Europe/London', 'America/New_York']);
  assert.deepEqual(
    hourRanges(two, (r) => r.allWork).map(([a, b]) => [iso(a), iso(b)]),
    [['2026-01-15T14:00:00Z', '2026-01-15T18:00:00Z']],
  );
  assert.deepEqual(
    hourRanges(two, (r) => r.allAwake).map(([a, b]) => [iso(a), iso(b)]),
    [['2026-01-15T13:00:00Z', '2026-01-15T22:00:00Z']],
  );

  // Days on which the clocks change are 23 or 25 hours long.
  assert.equal(meetingRows('America/New_York', { year: 2024, month: 3, day: 10 }, ['America/New_York']).length, 23);
  assert.equal(meetingRows('America/New_York', { year: 2024, month: 11, day: 3 }, ['America/New_York']).length, 25);
});

test('search finds cities by name, by country, in the current language and in English', () => {
  assert.equal(ids('tok', 'en')[0], 'tokyo');
  assert.ok(!ids('tok', 'en').some((id) => /Vladivostok/.test(id)), 'only the start of a word matches');
  assert.equal(ids('東京', 'ja')[0], 'tokyo');
  assert.equal(ids('とうきょう', 'ja')[0], 'tokyo');
  assert.equal(ids('ろんどん', 'ja')[0], 'london'); // hiragana for a katakana name
  assert.equal(ids('london', 'ja')[0], 'london'); // English works in any language
  assert.equal(ids('东京', 'zh')[0], 'tokyo');
  assert.equal(ids('도쿄', 'ko')[0], 'tokyo');
  assert.equal(ids('طوكيو', 'ar')[0], 'tokyo');
  assert.equal(ids('القاهره', 'ar')[0], 'cairo'); // spelled with ه instead of ة
  assert.equal(ids('اثينا', 'ar')[0], 'athens'); // without the hamza
  assert.equal(ids('टोक्यो', 'hi')[0], 'tokyo');
  assert.equal(ids('फीनिक्स', 'hi')[0], 'phoenix'); // without the nukta
  assert.equal(ids('sao paulo', 'en')[0], 'sao-paulo'); // without the accent
  assert.deepEqual(ids('SÃO', 'pt').slice(0, 2), ['san-francisco', 'sao-paulo']); // São Francisco, São Paulo: west to east
  assert.equal(ids('st johns', 'en')[0], 'st-johns');
  assert.equal(ids('Nueva York', 'es')[0], 'new-york');
  assert.equal(ids('Moskau', 'de')[0], 'moscow');
  assert.equal(ids('bombay', 'en')[0], 'mumbai'); // older names
  assert.equal(ids('gmt', 'en')[0], 'utc');

  assert.deepEqual(ids('nepal', 'en'), ['kathmandu']);
  assert.deepEqual(ids('日本', 'ja'), ['tokyo']);
  assert.deepEqual(ids('japon', 'fr'), ['tokyo']);
  assert.deepEqual(ids('japón', 'es'), ['tokyo']);
  assert.deepEqual(ids('الهند', 'ar').slice(0, 4).sort(), ['bengaluru', 'delhi', 'kolkata', 'mumbai']);
  assert.ok(ids('australia', 'en').includes('eucla') && ids('australia', 'en').includes('lord-howe'));
  assert.ok(ids('usa', 'en').includes('chicago'));
  // City names come before countries: "India" before "Indianapolis" would be wrong the other way round.
  assert.equal(ids('new', 'en')[0], 'new-york');

  assert.deepEqual(ids('', 'en'), []);
  assert.deepEqual(ids('   ', 'en'), []);
  assert.deepEqual(ids('zzzzqq', 'en'), []);
  assert.deepEqual(ids('<b>', 'en'), []);
  assert.equal(normalize('  São-Paulo '), 'sao paulo');
  assert.equal(normalize('St. John’s'), 'st johns');
});

// --------------------------------------------------------------- browser ----

const clean = async (locator) => (await locator.innerText()).replace(/\s+/g, ' ').trim();
const sideways = (page) => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
const cityOrder = (page) => page.locator('[data-wc="list"] > li').evaluateAll((items) => items.map((li) => li.dataset.city));
const viewLabel = (page, index) => page.locator('#tool-world-clock .segmented').first().locator('label').nth(index);
const formatLabel = (page, index) => page.locator('#tool-world-clock .segmented').nth(1).locator('label').nth(index);

async function openConvert(page) {
  await viewLabel(page, 1).click();
  await page.waitForSelector('[data-wc="date"]');
}

test('clocks show the right time in every listed city', async () => {
  const site = await open({ contextOptions: { timezoneId: 'Europe/Berlin' } });
  try {
    await site.page.clock.setFixedTime(new Date('2026-01-15T20:30:15Z'));
    await site.goto('world-clock');
    const page = site.page;

    assert.equal(await clean(page.locator('[data-wc="local-time"]')), '9:30:15 PM');
    assert.equal(await clean(page.locator('[data-wc="local-date"]')), 'Thursday, January 15, 2026');
    assert.equal(await clean(page.locator('[data-wc="local-offset"]')), 'UTC+1');
    assert.match(await clean(page.locator('[data-wc="local-zone"]')), /Central European/);
    assert.deepEqual(await cityOrder(page), ['new-york', 'london', 'tokyo', 'sydney']);

    const row = (id) => page.locator(`[data-city="${id}"]`);
    assert.equal(await clean(row('new-york').locator('.wc-city__time')), '3:30 PM');
    assert.match(await clean(row('new-york').locator('.wc-city__meta')), /United States · UTC\u22125 · 6 hr behind you/);
    assert.equal(await row('new-york').locator('.wc-city__day').isVisible(), false);
    assert.equal(await clean(row('london').locator('.wc-city__time')), '8:30 PM');
    assert.match(await clean(row('london').locator('.wc-city__meta')), /UTC\+0 · 1 hr behind you/);
    assert.equal(await clean(row('tokyo').locator('.wc-city__time')), '5:30 AM');
    assert.match(await clean(row('tokyo').locator('.wc-city__meta')), /Japan · UTC\+9 · 8 hr ahead of you/);
    assert.equal(await clean(row('tokyo').locator('.wc-city__day')), 'Tomorrow Fri, Jan 16');
    assert.equal(await clean(row('sydney').locator('.wc-city__time')), '7:30 AM');
    assert.match(await clean(row('sydney').locator('.wc-city__meta')), /UTC\+11/); // summer time in January

    // 24-hour clock, remembered after a reload.
    await formatLabel(page, 1).click();
    assert.equal(await clean(page.locator('[data-wc="local-time"]')), '21:30:15');
    assert.equal(await clean(row('tokyo').locator('.wc-city__time')), '05:30');
    await page.reload();
    await page.waitForSelector('[data-wc="local-time"]');
    assert.equal(await clean(page.locator('[data-wc="local-time"]')), '21:30:15');
    assert.equal(await clean(page.locator('[data-city="new-york"] .wc-city__time')), '15:30');
    assert.deepEqual(site.errors, []);
  } finally {
    await site.close();
  }
});

test('the clock ticks every second and stops when the tool closes', async () => {
  const site = await open({ contextOptions: { timezoneId: 'Asia/Kolkata' } });
  try {
    const page = site.page;
    await page.clock.install({ time: new Date('2026-06-30T18:29:50.300Z') });
    await site.goto('world-clock');
    await page.clock.pauseAt(new Date('2026-06-30T18:29:57.650Z'));
    // India is UTC+5:30, so this is three seconds before midnight on 1 July.
    assert.equal(await clean(page.locator('[data-wc="local-time"]')), '11:59:57 PM');
    assert.equal(await clean(page.locator('[data-wc="local-date"]')), 'Tuesday, June 30, 2026');
    await page.clock.runFor(1000);
    assert.equal(await clean(page.locator('[data-wc="local-time"]')), '11:59:58 PM');
    await page.clock.runFor(2000);
    assert.equal(await clean(page.locator('[data-wc="local-time"]')), '12:00:00 AM');
    assert.equal(await clean(page.locator('[data-wc="local-date"]')), 'Wednesday, July 1, 2026');
    // Tokyo is three and a half hours ahead of India.
    assert.equal(await clean(page.locator('[data-city="tokyo"] .wc-city__time')), '3:30 AM');
    // Ten minutes later the display is exactly ten minutes on: no drift.
    await page.clock.runFor(600000);
    assert.equal(await clean(page.locator('[data-wc="local-time"]')), '12:10:00 AM');

    // Leaving the tool stops the timer: the old element is never written again.
    const old = await page.locator('[data-wc="local-time"]').elementHandle();
    await page.evaluate(() => {
      location.hash = '#/';
    });
    await page.waitForSelector('#tool-tray a');
    await page.clock.runFor(5000);
    assert.equal((await old.evaluate((el) => el.textContent)).replace(/\s+/g, ' '), '12:10:00 AM');
    assert.deepEqual(site.errors, []);
  } finally {
    await site.close();
  }
});

test('add a city by searching, reorder with the keyboard, remove, and keep the list', async () => {
  const site = await open({ contextOptions: { timezoneId: 'Europe/Berlin' } });
  try {
    await site.page.clock.setFixedTime(new Date('2026-01-15T12:00:00Z'));
    await site.goto('world-clock');
    const page = site.page;
    const search = page.locator('[data-wc="search"]');
    const results = page.locator('[data-wc="results"] button');

    // By country: Nepal has one city, at UTC+5:45.
    await search.fill('nep');
    assert.equal(await results.count(), 1);
    assert.match(await clean(results.first()), /Kathmandu Nepal · UTC\+5:45/);
    await search.press('Enter');
    assert.deepEqual(await cityOrder(page), ['new-york', 'london', 'tokyo', 'sydney', 'kathmandu']);
    assert.equal(await clean(page.locator('[data-city="kathmandu"] .wc-city__time')), '5:45 PM');
    assert.match(await clean(page.locator('[data-city="kathmandu"] .wc-city__meta')), /4 hr 45 min ahead of you/);
    assert.equal(await search.inputValue(), '');
    assert.equal(await results.count(), 0);

    // A city already on the list is shown, but cannot be added twice.
    await search.fill('Tokyo');
    assert.equal(await results.first().isDisabled(), true);
    assert.match(await clean(results.first()), /On your list/);
    await search.press('Enter');
    assert.equal((await cityOrder(page)).length, 5);

    // Nothing found: a helpful note, no error, and the query is shown as text.
    await search.fill('<img src=x onerror=alert(1)>');
    assert.equal(await results.count(), 0);
    assert.match(await clean(page.locator('[data-wc="search-note"]')), /No city matches “<img src=x onerror=alert\(1\)>”/);
    assert.equal(await page.locator('#tool-world-clock img').count(), 0);

    // Arrow down into the results and add with Enter.
    await search.fill('chatham');
    await search.press('ArrowDown');
    await page.keyboard.press('Enter');
    assert.equal((await cityOrder(page)).at(-1), 'chatham');
    assert.match(await clean(page.locator('[data-city="chatham"] .wc-city__meta')), /New Zealand · UTC\+13:45/);

    // Reorder with the keyboard: focus stays on the button that was pressed.
    await page.locator('[data-city="chatham"] [data-act="up"]').focus();
    await page.keyboard.press('Enter');
    await page.keyboard.press('Enter');
    assert.deepEqual(await cityOrder(page), ['new-york', 'london', 'tokyo', 'chatham', 'sydney', 'kathmandu']);
    assert.deepEqual(await page.evaluate(() => [document.activeElement.dataset.act, document.activeElement.closest('li').dataset.city]), ['up', 'chatham']);
    await page.locator('[data-city="new-york"] [data-act="down"]').click();
    assert.deepEqual((await cityOrder(page)).slice(0, 2), ['london', 'new-york']);
    assert.equal(await page.locator('[data-city="london"] [data-act="up"]').isDisabled(), true);
    assert.equal(await page.locator('[data-city="kathmandu"] [data-act="down"]').isDisabled(), true);
    assert.equal(await page.locator('[data-city="tokyo"] [data-act="remove"]').getAttribute('aria-label'), 'Remove Tokyo');

    await page.locator('[data-city="tokyo"] [data-act="remove"]').click();
    const expected = ['london', 'new-york', 'chatham', 'sydney', 'kathmandu'];
    assert.deepEqual(await cityOrder(page), expected);

    await page.reload();
    await page.waitForSelector('[data-wc="list"]');
    assert.deepEqual(await cityOrder(page), expected);

    // Removing everything leaves a friendly empty state, and that is remembered too.
    for (let i = 0; i < expected.length; i += 1) await page.locator('[data-act="remove"]').first().click();
    assert.deepEqual(await cityOrder(page), []);
    assert.match(await clean(page.locator('#tool-world-clock')), /No cities yet/);
    await page.reload();
    await page.waitForSelector('[data-wc="local-time"]');
    assert.deepEqual(await cityOrder(page), []);
    assert.deepEqual(site.errors, []);
  } finally {
    await site.close();
  }
});

test('convert a time between zones, across daylight-saving changes', async () => {
  const site = await open({ contextOptions: { timezoneId: 'Europe/Berlin' } });
  try {
    await site.page.clock.setFixedTime(new Date('2026-01-15T12:00:00Z'));
    await site.goto('world-clock');
    const page = site.page;
    await openConvert(page);
    const result = page.locator('[data-wc="result"]');
    const place = (id) => page.locator(`[data-wc="elsewhere"] tr[data-place="${id}"] td`);

    // Opens on "now", from your own zone to the first city on the list.
    assert.equal(await page.inputValue('[data-wc="date"]'), '2026-01-15');
    assert.equal(await page.inputValue('[data-wc="time"]'), '13:00');
    assert.equal(await page.inputValue('[data-wc="from"]'), 'local');
    assert.equal(await page.inputValue('[data-wc="to"]'), 'new-york');
    assert.equal(await clean(result), '7:00 AM');

    // Tokyo 2020 opening ceremony: 20:00 in Tokyo on 23 July 2021.
    await page.fill('[data-wc="date"]', '2021-07-23');
    await page.fill('[data-wc="time"]', '20:00');
    await page.selectOption('[data-wc="from"]', 'tokyo');
    assert.equal(await clean(result), '7:00 AM'); // New York, on summer time
    assert.match(await clean(page.locator('[data-wc="result-date"]')), /Friday, July 23, 2021/);
    assert.match(await clean(page.locator('[data-wc="result-meta"]')), /United States · UTC\u22124/);
    assert.match(await clean(place('london')), /12:00 PM Fri, Jul 23/);
    assert.match(await clean(place('local')), /1:00 PM/);
    assert.match(await clean(place('sydney')), /9:00 PM/);
    assert.equal(await page.locator('[data-wc="notice"]').isVisible(), false);

    // A one-off destination that is not on the list, on the next calendar day.
    await page.selectOption('[data-wc="to"]', 'kiritimati');
    assert.equal(await clean(result), '1:00 AM');
    assert.match(await clean(page.locator('[data-wc="result-date"]')), /Saturday, July 24, 2021 \+1 day/);
    assert.match(await clean(place('kiritimati')), /1:00 AM Sat, Jul 24 \+1 day/);

    // 02:30 on 10 March 2024 does not exist in New York.
    await page.selectOption('[data-wc="from"]', 'new-york');
    await page.selectOption('[data-wc="to"]', 'utc');
    await page.fill('[data-wc="date"]', '2024-03-10');
    await page.fill('[data-wc="time"]', '02:30');
    assert.match(await clean(page.locator('[data-wc="notice"]')), /New York: 2:30 AM does not exist on this date.*Using 3:30 AM instead/);
    assert.equal(await clean(result), '7:30 AM');
    assert.equal(await page.locator('[data-wc="later"]').isVisible(), false);

    // 01:30 on 3 November 2024 happens twice there.
    await page.fill('[data-wc="date"]', '2024-11-03');
    await page.fill('[data-wc="time"]', '01:30');
    assert.match(await clean(page.locator('[data-wc="notice"]')), /1:30 AM happens twice.*first one \(UTC\u22124\)/);
    assert.equal(await clean(result), '5:30 AM');
    await page.locator('[data-wc="later"]').check();
    assert.match(await clean(page.locator('[data-wc="notice"]')), /second one \(UTC\u22125\)/);
    assert.equal(await clean(result), '6:30 AM');
    assert.equal(await page.locator('.wc-meet tbody tr').count(), 25); // a 25-hour day

    // Swap keeps the same moment: 06:30 UTC is the second 01:30 in New York.
    await page.locator('[data-wc="swap"]').click();
    assert.equal(await page.inputValue('[data-wc="from"]'), 'utc');
    assert.equal(await page.inputValue('[data-wc="to"]'), 'new-york');
    assert.equal(await page.inputValue('[data-wc="time"]'), '06:30');
    assert.equal(await clean(result), '1:30 AM');
    assert.match(await clean(page.locator('[data-wc="result-meta"]')), /UTC\u22125/);

    // "Set to now" returns to the current moment in the zone the time is in.
    await page.locator('[data-wc="now"]').click();
    assert.equal(await page.inputValue('[data-wc="date"]'), '2026-01-15');
    assert.equal(await page.inputValue('[data-wc="time"]'), '12:00');
    assert.equal(await clean(result), '7:00 AM');
    assert.deepEqual(site.errors, []);
  } finally {
    await site.close();
  }
});

test('meeting table marks working and waking hours with more than colour', async () => {
  const site = await open({ contextOptions: { timezoneId: 'Europe/London' } });
  try {
    await site.page.clock.setFixedTime(new Date('2026-01-15T12:00:00Z'));
    await site.goto('world-clock');
    const page = site.page;
    // Leave only New York on the list: London (local) + New York.
    await page.locator('[data-city="tokyo"] [data-act="remove"]').click();
    await page.locator('[data-city="sydney"] [data-act="remove"]').click();
    await openConvert(page);
    await formatLabel(page, 1).click();
    await page.waitForSelector('.wc-meet');

    assert.deepEqual(await page.locator('.wc-meet thead th').allInnerTexts(), ['Your time', 'New York', 'Everyone']);
    const rows = page.locator('.wc-meet tbody tr');
    assert.equal(await rows.count(), 24);
    // 14:00 in London is 09:00 in New York: working hours for both.
    assert.equal(await clean(rows.nth(14)), '● 14:00 , working hours ● 09:00 , working hours ● working hours');
    assert.equal(await rows.nth(14).getAttribute('data-all'), 'work');
    // 13:00 / 08:00: working in London, merely awake in New York.
    assert.equal(await clean(rows.nth(13)), '● 13:00 , working hours ○ 08:00 , awake ○ awake');
    // 03:00 / 22:00 the day before: asleep, and New York is on the previous date.
    assert.equal(await clean(rows.nth(3)), '– 03:00 , asleep – 22:00\u22121 , asleep');
    assert.equal(await rows.nth(3).getAttribute('data-all'), 'asleep');
    assert.equal(await rows.nth(3).locator('sup').getAttribute('class'), 'ltr wc-cell__shift');

    const summary = await clean(page.locator('[data-wc="meet-summary"]'));
    assert.match(summary, /Everyone is in working hours: 14:00 – 18:00/);
    assert.match(summary, /Everyone is awake: 13:00 – 22:00/);
    assert.match(await clean(page.locator('.wc-legend')), /● Working hours \(09:00 – 18:00\) ○ Awake \(08:00 – 22:00\) – Probably asleep/);

    // Opposite sides of the world: say so plainly.
    await page.selectOption('[data-wc="to"]', 'honolulu');
    await page.selectOption('[data-wc="from"]', 'tokyo');
    assert.match(await clean(page.locator('[data-wc="meet-summary"]')), /no hour on this day when everyone is awake/);
    assert.equal(await sideways(page), 0);
    assert.deepEqual(site.errors, []);
  } finally {
    await site.close();
  }
});

test('empty and invalid date or time give a neutral result, not an error dump', async () => {
  const site = await open({ contextOptions: { timezoneId: 'Europe/Berlin' } });
  try {
    await site.goto('world-clock');
    const page = site.page;
    await openConvert(page);
    const body = () => clean(page.locator('#tool-world-clock'));

    await page.fill('[data-wc="time"]', '');
    assert.equal(await clean(page.locator('[data-wc="result"]')), '—');
    assert.match(await body(), /Choose a date and a time\./);
    assert.equal(await page.locator('.wc-meet').isVisible(), false);
    assert.doesNotMatch(await body(), /NaN|undefined|Invalid Date|null/);

    await page.fill('[data-wc="time"]', '10:00');
    await page.fill('[data-wc="date"]', '');
    assert.equal(await clean(page.locator('[data-wc="result"]')), '—');
    assert.doesNotMatch(await body(), /NaN|undefined|Invalid Date|null/);

    // Outside the supported years: say what to do, next to the field.
    await page.fill('[data-wc="date"]', '1850-06-01');
    assert.equal(await page.getAttribute('[data-wc="date"]', 'aria-invalid'), 'true');
    assert.equal(await clean(page.locator('#wc-date-error')), 'Choose a year from 1900 to 2100.');
    assert.equal(await clean(page.locator('[data-wc="result"]')), '—');

    // Browsers without a date picker hand over whatever was typed.
    await page.evaluate(() => {
      for (const [name, value] of [
        ['date', '19.12.2026'],
        ['time', 'half past nine'],
      ]) {
        const input = document.querySelector(`[data-wc="${name}"]`);
        input.type = 'text';
        input.value = value;
        input.dispatchEvent(new Event('input', { bubbles: true }));
      }
    });
    assert.match(await clean(page.locator('#wc-date-error')), /year-month-day, for example 2026-03-28/);
    assert.match(await clean(page.locator('#wc-time-error')), /24-hour clock, for example 14:30/);
    assert.equal(await page.getAttribute('[data-wc="time"]', 'aria-invalid'), 'true');
    assert.equal(await clean(page.locator('[data-wc="result"]')), '—');

    // And a typed date in a looser shape is still understood.
    await page.evaluate(() => {
      for (const [name, value] of [
        ['date', '2026/7/4'],
        ['time', '9:30'],
      ]) {
        const input = document.querySelector(`[data-wc="${name}"]`);
        input.value = value;
        input.dispatchEvent(new Event('input', { bubbles: true }));
      }
    });
    assert.equal(await page.getAttribute('[data-wc="date"]', 'aria-invalid'), null);
    assert.equal(await clean(page.locator('[data-wc="result"]')), '3:30 AM'); // Berlin (UTC+2) -> New York (UTC-4)
    assert.deepEqual(site.errors, []);
  } finally {
    await site.close();
  }
});

test('mounts in all ten languages at 320 px with no errors and no sideways scroll', async () => {
  const site = await open({ viewport: { width: 320, height: 700 }, contextOptions: { timezoneId: 'Asia/Dubai' } });
  try {
    const page = site.page;
    const names = new Set();
    for (const lang of LANG_CODES) {
      await site.goto('world-clock', { lang });
      await viewLabel(page, 0).click();
      await page.waitForSelector('[data-wc="local-time"]');
      assert.match(await clean(page.locator('[data-wc="local-time"]')), /\d{1,2}:\d{2}:\d{2}/, lang);
      assert.equal(await page.locator('[data-wc="list"] > li').count(), 4, lang);
      assert.ok((await sideways(page)) <= 0, `${lang}: clocks view scrolls sideways`);
      names.add(await clean(page.locator('[data-city="tokyo"] .wc-city__name')));
      // Offsets read left to right everywhere, including in Arabic.
      assert.equal(await page.locator('[data-wc="local-offset"]').getAttribute('class'), 'ltr');
      assert.equal(await clean(page.locator('[data-wc="local-offset"]')), 'UTC+4');
      assert.equal(await page.locator('[data-city="tokyo"] .wc-city__meta .ltr').evaluate((el) => getComputedStyle(el).direction), 'ltr');
      // Search in the language itself.
      const tokyo = { en: 'Tokyo', ja: '東京', zh: '东京', es: 'Tokio', fr: 'Tokyo', de: 'Tokio', pt: 'Tóquio', ko: '도쿄', ar: 'طوكيو', hi: 'टोक्यो' }[lang];
      await page.fill('[data-wc="search"]', tokyo);
      assert.equal(await page.locator('[data-wc="results"] button').first().getAttribute('data-place'), 'tokyo', lang);
      assert.ok((await sideways(page)) <= 0, `${lang}: search results scroll sideways`);
      assert.doesNotMatch(await clean(page.locator('#tool-world-clock')), /NaN|undefined|Invalid Date|\bnull\b/, lang);

      await openConvert(page);
      await page.fill('[data-wc="date"]', '2024-11-03');
      await page.fill('[data-wc="time"]', '01:30');
      await page.selectOption('[data-wc="from"]', 'new-york');
      await page.selectOption('[data-wc="to"]', 'kathmandu');
      assert.equal(await page.locator('[data-wc="notice"]').isVisible(), true, lang);
      assert.match(await clean(page.locator('[data-wc="result"]')), /11:15/, lang);
      assert.equal(await page.locator('.wc-meet tbody tr').count(), 25, lang);
      assert.ok((await sideways(page)) <= 0, `${lang}: convert view scrolls sideways`);
      const text = await clean(page.locator('#tool-world-clock'));
      assert.doesNotMatch(text, /NaN|undefined|Invalid Date|\bnull\b/, lang);
      // No string fell back to its key.
      assert.doesNotMatch(text, /\b(viewClocks|timeIn|overlapFirst|meetIntro|legendWork|bestNone|localOption)\b/, lang);
      assert.equal(await page.locator('[data-wc="result-meta"] .ltr').last().innerText(), 'UTC+5:45', lang);
    }
    assert.equal(names.size, 8, 'Tokyo is written eight different ways across the ten languages');
    assert.deepEqual(site.errors, []);
  } finally {
    await site.close();
  }
});

test('the list, the view and the typed time survive a language switch', async () => {
  const site = await open({ contextOptions: { timezoneId: 'America/Sao_Paulo' } });
  try {
    await site.goto('world-clock');
    const page = site.page;
    await page.fill('[data-wc="search"]', 'kathmandu');
    await page.locator('[data-wc="results"] button').first().click();
    await formatLabel(page, 1).click();
    await openConvert(page);
    await page.fill('[data-wc="date"]', '2027-05-06');
    await page.fill('[data-wc="time"]', '18:45');
    await page.selectOption('[data-wc="to"]', 'kathmandu');
    const before = await clean(page.locator('[data-wc="result"]'));
    assert.equal(before, '03:30'); // São Paulo UTC-3 -> Nepal UTC+5:45, next day

    await page.selectOption('#lang-select', 'ja');
    await page.waitForFunction(() => document.documentElement.lang === 'ja');
    await page.waitForSelector('[data-wc="date"]');
    assert.equal(await page.inputValue('[data-wc="date"]'), '2027-05-06');
    assert.equal(await page.inputValue('[data-wc="time"]'), '18:45');
    assert.equal(await page.inputValue('[data-wc="to"]'), 'kathmandu');
    assert.equal(await clean(page.locator('[data-wc="result"]')), '03:30');
    assert.match(await clean(page.locator('#tool-world-clock .result__label')), /カトマンズの時刻/);

    await viewLabel(page, 0).click();
    await page.waitForSelector('[data-wc="list"]');
    assert.deepEqual(await cityOrder(page), ['new-york', 'london', 'tokyo', 'sydney', 'kathmandu']);
    assert.equal(await clean(page.locator('[data-city="kathmandu"] .wc-city__name')), 'カトマンズ');
    assert.match(await clean(page.locator('[data-wc="local-time"]')), /^\d{2}:\d{2}:\d{2}$/); // still 24-hour
    assert.deepEqual(site.errors, []);
  } finally {
    await site.close();
  }
});

test('works when the device zone is not a listed city, and without Intl.supportedValuesOf', async () => {
  const site = await open({ contextOptions: { timezoneId: 'Europe/Oslo' } });
  try {
    await site.context.addInitScript(() => {
      delete Intl.supportedValuesOf;
    });
    await site.page.clock.setFixedTime(new Date('2026-07-01T10:00:00Z'));
    await site.goto('world-clock');
    const page = site.page;
    assert.equal(await page.evaluate(() => typeof Intl.supportedValuesOf), 'undefined');
    assert.equal(await clean(page.locator('[data-wc="local-time"]')), '12:00:00 PM');
    assert.equal(await clean(page.locator('[data-wc="local-offset"]')), 'UTC+2');
    assert.match(await clean(page.locator('[data-wc="local-zone"]')), /Central European/);
    assert.equal((await cityOrder(page)).length, 4);
    // The curated list still searches; other zones are simply not offered.
    await page.fill('[data-wc="search"]', 'tehran');
    assert.match(await clean(page.locator('[data-wc="results"] button').first()), /Tehran Iran · UTC\+3:30/);
    await page.fill('[data-wc="search"]', 'oslo');
    assert.equal(await page.locator('[data-wc="results"] button').count(), 0);
    assert.match(await clean(page.locator('[data-wc="search-note"]')), /No city matches “oslo”/);

    await openConvert(page);
    assert.match(await page.locator('[data-wc="from"] option:checked').innerText(), /^Your time \(Central European Time\)$/);
    assert.equal(await clean(page.locator('[data-wc="result"]')), '6:00 AM'); // New York
    assert.deepEqual(site.errors, []);
  } finally {
    await site.close();
  }
});

test('other zones can be added by name, and a renamed zone id is recognised', async () => {
  // Chromium reports India as "Asia/Calcutta"; the city list says "Asia/Kolkata".
  const site = await open({ contextOptions: { timezoneId: 'Asia/Calcutta' } });
  try {
    await site.page.clock.setFixedTime(new Date('2026-01-15T12:00:00Z'));
    await site.goto('world-clock');
    const page = site.page;
    assert.equal(await clean(page.locator('[data-wc="local-time"]')), '5:30:00 PM');
    assert.equal(await clean(page.locator('[data-wc="local-offset"]')), 'UTC+5:30');
    await page.fill('[data-wc="search"]', 'delhi');
    await page.locator('[data-wc="results"] button').first().click();
    assert.match(await clean(page.locator('[data-city="delhi"] .wc-city__meta')), /India · UTC\+5:30 · Same time as you/);

    // A zone that is not one of the curated cities, found through Intl.
    await page.fill('[data-wc="search"]', 'oslo');
    assert.match(await clean(page.locator('[data-wc="results"] button').first()), /Oslo Europe\/Oslo · UTC\+1/);
    await page.locator('[data-wc="results"] button').first().click();
    assert.equal(await clean(page.locator('[data-city="Europe/Oslo"] .wc-city__time')), '1:00 PM');
    await page.locator('[data-city="Europe/Oslo"] [data-act="up"]').click();
    assert.equal((await cityOrder(page)).at(-2), 'Europe/Oslo');
    await page.reload();
    await page.waitForSelector('[data-wc="list"]');
    assert.ok((await cityOrder(page)).includes('Europe/Oslo'));
    assert.deepEqual(site.errors, []);
  } finally {
    await site.close();
  }
});

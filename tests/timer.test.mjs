import { test } from 'node:test';
import assert from 'node:assert/strict';
import { open, LANG_CODES } from './helpers.mjs';
import strings from '../tools/timer/strings.js';
import counterStrings from '../tools/text-counter/strings.js';
import core from '../locales/core.js';
import {
  MAX_TIMER_MS,
  DEFAULT_TIMER_MS,
  PRESET_MINUTES,
  RING_MS,
  MAX_LAPS,
  ALARM_NOTES,
  ALARM_CYCLE_SECONDS,
  clampDuration,
  partsToMs,
  msToParts,
  formatCountdown,
  formatStopwatch,
  localeClock,
  createTimer,
  timerSet,
  timerStart,
  timerAdvance,
  timerPause,
  timerResume,
  timerAdd,
  timerReset,
  timerRestart,
  timerSeen,
  timerRemaining,
  timerProgress,
  reviveTimer,
  createStopwatch,
  swElapsed,
  swStart,
  swStop,
  swLap,
  swReset,
  reviveStopwatch,
  lapRows,
  lapsToText,
  alarmSamples,
  volumeToGain,
  reviveSettings,
  inspectEngine,
} from '../tools/timer/tool.js';

const SECOND = 1000;
const MINUTE = 60 * SECOND;
const HOUR = 60 * MINUTE;

// ================================================================ pure logic ==

test('durations: parts add up, carry over and are clamped to 99:59:59', () => {
  assert.equal(MAX_TIMER_MS, 359999000); // 99 h 59 min 59 s
  assert.equal(DEFAULT_TIMER_MS, 300000);
  assert.deepEqual(PRESET_MINUTES, [1, 3, 5, 10, 15, 25, 30, 60]);

  assert.equal(partsToMs({ m: 5 }), 5 * MINUTE);
  assert.equal(partsToMs({ h: 1, m: 1, s: 1 }), 3661000);
  assert.equal(partsToMs({ m: 90 }), 90 * MINUTE); // more than 59 is fine
  assert.equal(partsToMs({ s: 90 }), 90 * SECOND);
  assert.equal(partsToMs({ m: 1.5 }), 90 * SECOND); // a minute and a half
  assert.equal(partsToMs({ h: 0.1 }), 6 * MINUTE);
  assert.equal(partsToMs({ s: 0.4 }), 0); // rounded to whole seconds
  assert.equal(partsToMs({}), 0);
  assert.equal(partsToMs({ h: 99, m: 59, s: 59 }), MAX_TIMER_MS);
  assert.equal(partsToMs({ h: 100 }), MAX_TIMER_MS);
  assert.equal(partsToMs({ h: 1e9, m: 1e9, s: 1e9 }), MAX_TIMER_MS);
  assert.ok(Number.isNaN(partsToMs({ m: -1 })));
  assert.ok(Number.isNaN(partsToMs({ m: NaN })));
  assert.ok(Number.isNaN(partsToMs({ s: Infinity })));
  assert.ok(Number.isNaN(partsToMs({ h: '5' })));

  assert.deepEqual(msToParts(90 * MINUTE), { h: 1, m: 30, s: 0 });
  assert.deepEqual(msToParts(3661000), { h: 1, m: 1, s: 1 });
  assert.deepEqual(msToParts(MAX_TIMER_MS), { h: 99, m: 59, s: 59 });
  assert.deepEqual(msToParts(1), { h: 0, m: 0, s: 1 }); // rounded up
  assert.deepEqual(msToParts(0), { h: 0, m: 0, s: 0 });
  assert.deepEqual(msToParts(-500), { h: 0, m: 0, s: 0 });
  assert.deepEqual(msToParts(NaN), { h: 0, m: 0, s: 0 });

  assert.equal(clampDuration(1499), 1000);
  assert.equal(clampDuration(-1), 0);
  assert.equal(clampDuration(NaN), 0);
  assert.equal(clampDuration(Infinity), 0);
  assert.equal(clampDuration(1e12), MAX_TIMER_MS);
});

test('countdown text rounds seconds up; stopwatch text rounds hundredths down', () => {
  assert.equal(formatCountdown(5 * MINUTE), '05:00');
  assert.equal(formatCountdown(5 * MINUTE - 1), '05:00'); // a millisecond in, still 05:00
  assert.equal(formatCountdown(5 * MINUTE - SECOND), '04:59');
  assert.equal(formatCountdown(1), '00:01'); // 00:00 only when it really is over
  assert.equal(formatCountdown(0), '00:00');
  assert.equal(formatCountdown(-3000), '00:00');
  assert.equal(formatCountdown(59 * MINUTE + 59 * SECOND), '59:59');
  assert.equal(formatCountdown(HOUR), '01:00:00');
  assert.equal(formatCountdown(3661000), '01:01:01');
  assert.equal(formatCountdown(86399000), '23:59:59');
  assert.equal(formatCountdown(MAX_TIMER_MS), '99:59:59');
  assert.equal(formatCountdown(59 * MINUTE + 59 * SECOND, { hours: true }), '00:59:59');

  assert.equal(formatStopwatch(0), '00:00.00');
  assert.equal(formatStopwatch(9), '00:00.00'); // not yet a hundredth
  assert.equal(formatStopwatch(10), '00:00.01');
  assert.equal(formatStopwatch(9580), '00:09.58'); // 100 m world record
  assert.equal(formatStopwatch(59999), '00:59.99');
  assert.equal(formatStopwatch(60000), '01:00.00');
  assert.equal(formatStopwatch(3599999), '59:59.99');
  assert.equal(formatStopwatch(HOUR), '01:00:00.00');
  assert.equal(formatStopwatch(7235000), '02:00:35.00'); // marathon world record, 2:00:35
  assert.equal(formatStopwatch(100 * HOUR + 10), '100:00:00.01');
  assert.equal(formatStopwatch(-50), '00:00.00');
  assert.equal(formatStopwatch(NaN), '00:00.00');
  assert.equal(formatStopwatch(9580, { decimal: ',' }), '00:09,58');
});

test('the locale decides the decimal mark; digits stay Latin in Arabic and Hindi', () => {
  assert.equal(localeClock('en').stopwatch(9580), '00:09.58');
  assert.equal(localeClock('ja').stopwatch(9580), '00:09.58');
  assert.equal(localeClock('de').stopwatch(9580), '00:09,58');
  assert.equal(localeClock('fr').stopwatch(9580), '00:09,58');
  assert.equal(localeClock('es').stopwatch(3723450), '01:02:03,45');
  assert.equal(localeClock('pt').decimal, ',');
  assert.equal(localeClock('ar-u-nu-latn').stopwatch(61230), '01:01.23');
  assert.equal(localeClock('hi-u-nu-latn').countdown(HOUR), '01:00:00');
  assert.equal(localeClock('ko').countdown(299001), '05:00');
  assert.equal(localeClock('zh-Hans').countdown(59 * MINUTE, true), '00:59:00');
});

test('timer: everything follows from the end time, never from counting ticks', () => {
  const t0 = 1_700_000_000_000;
  const idle = createTimer();
  assert.equal(idle.status, 'idle');
  assert.equal(timerRemaining(idle, t0), 5 * MINUTE);
  assert.equal(timerProgress(idle, t0), 0);

  const running = timerStart(idle, 5 * MINUTE, t0);
  assert.equal(running.status, 'running');
  assert.equal(running.endAt, t0 + 5 * MINUTE);
  assert.equal(timerRemaining(running, t0), 5 * MINUTE);
  assert.equal(timerRemaining(running, t0 + 1), 5 * MINUTE - 1);
  assert.equal(timerRemaining(running, t0 + 150 * SECOND), 150 * SECOND);
  assert.equal(timerProgress(running, t0 + 150 * SECOND), 0.5);
  assert.equal(timerProgress(running, t0 + 75 * SECOND), 0.25);

  // However rarely anyone looks (a throttled tab, a closed laptop lid), the
  // answer is the same, and the timer finishes at its end time, not at the
  // moment somebody noticed.
  assert.equal(timerAdvance(running, t0 + 5 * MINUTE - 1), running);
  const done = timerAdvance(running, t0 + 5 * MINUTE);
  assert.equal(done.status, 'done');
  assert.equal(done.finishedAt, t0 + 5 * MINUTE);
  assert.equal(done.seen, false);
  const noticedLate = timerAdvance(running, t0 + 10 * HOUR);
  assert.equal(noticedLate.finishedAt, t0 + 5 * MINUTE);
  assert.equal(timerRemaining(done, t0 + 10 * HOUR), 0);
  assert.equal(timerProgress(done, t0 + 10 * HOUR), 1);
  assert.equal(timerAdvance(done, t0 + 11 * HOUR), done);
  assert.equal(timerRemaining(running, t0 + 6 * MINUTE), 0); // never negative

  // Nothing to start.
  assert.equal(timerStart(idle, 0, t0), idle);
  assert.equal(timerStart(idle, NaN, t0), idle);
  assert.equal(timerStart(idle, 400, t0), idle); // rounds to zero seconds
  assert.equal(timerStart(idle, 1e12, t0).endAt, t0 + MAX_TIMER_MS);
});

test('timer: pause, resume, add a minute, restart and reset', () => {
  const t0 = 1_700_000_000_000;
  const running = timerStart(createTimer(), 5 * MINUTE, t0);

  const paused = timerPause(running, t0 + 100 * SECOND);
  assert.equal(paused.status, 'paused');
  assert.equal(paused.remaining, 200 * SECOND);
  assert.equal(timerRemaining(paused, t0 + 3 * HOUR), 200 * SECOND); // time does not pass while paused
  assert.equal(timerAdvance(paused, t0 + 3 * HOUR), paused);
  assert.equal(timerProgress(paused, t0 + 3 * HOUR), 1 / 3);
  assert.equal(timerPause(paused, t0), paused);

  const t1 = t0 + 3 * HOUR;
  const resumed = timerResume(paused, t1);
  assert.equal(resumed.status, 'running');
  assert.equal(resumed.endAt, t1 + 200 * SECOND); // 100 s before the pause + 200 s after = 300 s
  assert.equal(timerResume(running, t1), running);

  // Pausing after the end time is too late: the timer is simply done.
  assert.equal(timerPause(running, t0 + 6 * MINUTE).status, 'done');

  // One more minute, running: the end moves, and so does the total.
  const longer = timerAdd(running, MINUTE, t0 + 2 * MINUTE);
  assert.equal(longer.endAt, t0 + 6 * MINUTE);
  assert.equal(longer.total, 6 * MINUTE);
  assert.equal(longer.set, 5 * MINUTE);
  assert.equal(timerRemaining(longer, t0 + 3 * MINUTE), 3 * MINUTE);
  assert.equal(timerProgress(longer, t0 + 3 * MINUTE), 0.5);
  // …and paused.
  const longerPaused = timerAdd(paused, MINUTE, t1);
  assert.equal(longerPaused.remaining, 260 * SECOND);
  assert.equal(longerPaused.total, 6 * MINUTE);
  // Never past 99:59:59 left.
  const full = timerStart(createTimer(), MAX_TIMER_MS, t0);
  assert.equal(timerAdd(full, MINUTE, t0), full);
  assert.equal(timerRemaining(timerAdd(full, MINUTE, t0 + 10 * SECOND), t0 + 10 * SECOND), MAX_TIMER_MS);
  // Not on a timer that is idle or already over.
  assert.equal(timerAdd(createTimer(), MINUTE, t0).status, 'idle');
  assert.equal(timerAdd(running, MINUTE, t0 + 10 * MINUTE).status, 'done');

  // Restart runs what was asked for, without the extra minute.
  const again = timerRestart(timerAdvance(longer, t0 + HOUR), t0 + HOUR);
  assert.equal(again.status, 'running');
  assert.equal(again.endAt, t0 + HOUR + 5 * MINUTE);
  assert.equal(again.total, 5 * MINUTE);

  // Reset keeps the duration for next time.
  const reset = timerReset(longer);
  assert.deepEqual(reset, createTimer(5 * MINUTE));
  assert.equal(timerReset(reset), reset);

  // The duration can only be changed while nothing is counting.
  assert.equal(timerSet(createTimer(), 90 * SECOND).set, 90 * SECOND);
  assert.equal(timerSet(createTimer(), 1e12).set, MAX_TIMER_MS);
  assert.equal(timerSet(createTimer(), -5).set, 0);
  assert.equal(timerSet(running, MINUTE), running);

  const done = timerAdvance(running, t0 + HOUR);
  assert.equal(timerSeen(done).seen, true);
  assert.equal(timerSeen(running), running);
});

test('timer: comes back from storage in the state it was left in', () => {
  const t0 = 1_700_000_000_000;
  const store = (state) => JSON.parse(JSON.stringify(state));
  const running = timerStart(createTimer(), 25 * MINUTE, t0);
  const paused = timerPause(running, t0 + 10 * MINUTE);
  const done = timerAdvance(running, t0 + HOUR);

  assert.deepEqual(reviveTimer(store(createTimer(90 * SECOND)), t0), createTimer(90 * SECOND));
  assert.deepEqual(reviveTimer(store(running), t0 + 7 * MINUTE), running);
  assert.equal(timerRemaining(reviveTimer(store(running), t0 + 7 * MINUTE), t0 + 7 * MINUTE), 18 * MINUTE);
  assert.deepEqual(reviveTimer(store(paused), t0 + 9 * HOUR), paused);
  assert.deepEqual(reviveTimer(store(done), t0 + 9 * HOUR), done);
  assert.deepEqual(reviveTimer(store(timerSeen(done)), t0 + 9 * HOUR), timerSeen(done));

  // The end time passed while the page was closed: finished then, not now.
  const missed = reviveTimer(store(running), t0 + 9 * HOUR);
  assert.equal(missed.status, 'done');
  assert.equal(missed.finishedAt, t0 + 25 * MINUTE);
  assert.equal(missed.seen, false);

  // Rubbish in storage never breaks the tool.
  for (const junk of [null, undefined, 'x', 42, [], {}, { status: 'running' }, { status: 'running', total: 5, endAt: 'soon' }, { status: 'paused', total: 60000, remaining: -4 }]) {
    assert.deepEqual(reviveTimer(junk, t0), createTimer(), JSON.stringify(junk));
  }
  // A running timer that claims to end more than 100 hours from now is not believable.
  assert.equal(reviveTimer({ ...store(running), endAt: t0 + 1000 * HOUR }, t0).status, 'idle');
  // The duration survives even when the rest is unusable.
  assert.deepEqual(reviveTimer({ status: 'nonsense', set: 42000 }, t0), createTimer(42000));
  assert.equal(reviveTimer({ status: 'idle', set: 0 }, t0).set, 0);
});

test('stopwatch: elapsed time, stop and resume, laps in whole hundredths', () => {
  const t0 = 1_700_000_000_000;
  const idle = createStopwatch();
  assert.equal(swElapsed(idle, t0), 0);
  assert.equal(swStop(idle, t0), idle);
  assert.equal(swLap(idle, t0), idle);

  let sw = swStart(idle, t0);
  assert.equal(swElapsed(sw, t0 + 1234), 1234);
  assert.equal(swStart(sw, t0 + 500), sw); // already running
  sw = swLap(sw, t0 + 12345); // 12.345 s is shown, and stored, as 12.34
  sw = swLap(sw, t0 + 22219);
  assert.deepEqual(sw.laps, [12340, 22210]);

  sw = swStop(sw, t0 + 30000);
  assert.equal(sw.status, 'stopped');
  assert.equal(swElapsed(sw, t0 + 5 * HOUR), 30000); // stopped means stopped
  assert.equal(swLap(sw, t0 + 5 * HOUR), sw);

  const t1 = t0 + 5 * HOUR;
  sw = swStart(sw, t1); // carry on
  assert.equal(swElapsed(sw, t1 + 2500), 32500);
  sw = swLap(sw, t1 + 7225);
  assert.deepEqual(sw.laps, [12340, 22210, 37220]);
  assert.equal(swElapsed(sw, t1 - 1000), 30000); // a clock set back never runs the stopwatch backwards

  assert.deepEqual(swReset(), createStopwatch());

  let many = swStart(createStopwatch(), t0);
  for (let i = 1; i <= MAX_LAPS + 5; i += 1) many = swLap(many, t0 + i * 100);
  assert.equal(many.laps.length, MAX_LAPS);
  assert.equal(MAX_LAPS, 999);
});

test('stopwatch: lap table, fastest and slowest, text for a spreadsheet', () => {
  const laps = [12340, 22210, 37220, 47210]; // lap times 12.34, 9.87, 15.01, 9.99
  assert.deepEqual(lapRows(laps), [
    { n: 4, lap: 9990, total: 47210, mark: null },
    { n: 3, lap: 15010, total: 37220, mark: 'slowest' },
    { n: 2, lap: 9870, total: 22210, mark: 'fastest' },
    { n: 1, lap: 12340, total: 12340, mark: null },
  ]);
  // The lap times add up to the total, to the hundredth.
  assert.equal(lapRows(laps).reduce((sum, row) => sum + row.lap, 0), 47210);

  assert.deepEqual(lapRows([]), []);
  assert.deepEqual(lapRows([5000]), [{ n: 1, lap: 5000, total: 5000, mark: null }]); // nothing to compare with
  assert.deepEqual(
    lapRows([5000, 10000, 15000]).map((row) => row.mark),
    [null, null, null],
  ); // all equal: no winner
  assert.deepEqual(
    lapRows([5000, 10000, 16000, 22000]).map((row) => row.mark),
    [null, 'slowest', null, 'fastest'],
  );
  // On a tie the earliest lap is marked.
  assert.deepEqual(
    lapRows([3000, 6000, 10000, 14000]).map((row) => [row.n, row.mark]),
    [
      [4, null],
      [3, 'slowest'],
      [2, null],
      [1, 'fastest'],
    ],
  );

  assert.equal(
    lapsToText(laps, ['Lap', 'Lap time', 'Total']),
    'Lap\tLap time\tTotal\n1\t00:12.34\t00:12.34\n2\t00:09.87\t00:22.21\n3\t00:15.01\t00:37.22\n4\t00:09.99\t00:47.21',
  );
  assert.equal(lapsToText([], ['a', 'b', 'c']), 'a\tb\tc');
  assert.equal(lapsToText([HOUR + 10], ['Runde', 'Rundenzeit', 'Gesamtzeit'], localeClock('de').stopwatch), 'Runde\tRundenzeit\tGesamtzeit\n1\t01:00:00,01\t01:00:00,01');
});

test('stopwatch: comes back from storage, and rubbish is ignored', () => {
  const t0 = 1_700_000_000_000;
  const store = (state) => JSON.parse(JSON.stringify(state));
  let sw = swLap(swStart(createStopwatch(), t0), t0 + 4000);
  assert.deepEqual(reviveStopwatch(store(sw), t0 + MINUTE), sw);
  assert.equal(swElapsed(reviveStopwatch(store(sw), t0 + MINUTE), t0 + MINUTE), MINUTE);
  sw = swStop(sw, t0 + 9000);
  assert.deepEqual(reviveStopwatch(store(sw), t0 + HOUR), sw);

  for (const junk of [null, 'x', 7, {}, { status: 'idle' }, { status: 'running' }, { status: 'running', accumulated: 0, startedAt: 'now' }, { status: 'stopped', accumulated: -1 }]) {
    assert.deepEqual(reviveStopwatch(junk, t0), createStopwatch(), JSON.stringify(junk));
  }
  // The device clock was moved back: start counting from now rather than from the future.
  const future = reviveStopwatch({ status: 'running', startedAt: t0 + HOUR, accumulated: 500, laps: [] }, t0);
  assert.equal(future.startedAt, t0);
  assert.equal(swElapsed(future, t0), 500);
  // Laps must rise and cannot lie beyond the elapsed time; the rest is dropped.
  assert.deepEqual(reviveStopwatch({ status: 'stopped', accumulated: 9000, laps: [1000, 3000, 2000, 4000] }, t0).laps, [1000, 3000]);
  assert.deepEqual(reviveStopwatch({ status: 'stopped', accumulated: 9000, laps: [1000, 99000] }, t0).laps, [1000]);
  assert.deepEqual(reviveStopwatch({ status: 'stopped', accumulated: 9000, laps: 'many' }, t0).laps, []);
});

test('the alarm is generated: three beeps of the right pitch, no clicks, room to loop', () => {
  assert.equal(RING_MS, 60000);
  for (const rate of [44100, 48000]) {
    const samples = alarmSamples(rate);
    assert.equal(samples.length, Math.round(rate * ALARM_CYCLE_SECONDS));
    let peak = 0;
    for (const v of samples) peak = Math.max(peak, Math.abs(v));
    assert.ok(peak > 0.5 && peak <= 1, `peak ${peak}`); // loud enough, never clipping
    // Starts and ends in silence, so looping it cannot click.
    assert.ok(Math.abs(samples[0]) < 1e-6);
    assert.ok(Math.abs(samples[samples.length - 1]) < 1e-6);

    // Each beep has the pitch it claims: a tone of f Hz crosses zero 2f times a second.
    for (const note of ALARM_NOTES) {
      const from = Math.round(note.at * rate);
      const to = Math.round((note.at + note.length) * rate);
      let crossings = 0;
      for (let i = from + 1; i < to; i += 1) if (samples[i - 1] < 0 !== samples[i] < 0) crossings += 1;
      const expected = 2 * note.hz * note.length;
      assert.ok(Math.abs(crossings - expected) <= 3, `${note.hz} Hz: ${crossings} crossings, expected about ${expected}`);
      // Fades out before the next beep starts.
      assert.ok(Math.abs(samples[to - 1]) < 0.02, `${note.hz} Hz ends at ${samples[to - 1]}`);
    }
    // A, C sharp, E: an A major chord, rising.
    assert.deepEqual(
      ALARM_NOTES.map((n) => Math.round(12 * Math.log2(n.hz / 440))),
      [12, 16, 19],
    );
    // The gaps between the beeps and the rest at the end are silent.
    const last = ALARM_NOTES[ALARM_NOTES.length - 1];
    for (let i = Math.round((last.at + last.length) * rate) + 1; i < samples.length; i += 1) assert.equal(samples[i], 0);
    assert.ok(ALARM_CYCLE_SECONDS - (last.at + last.length) >= 0.5);
  }

  assert.equal(volumeToGain(0), 0);
  assert.equal(volumeToGain(100), 1);
  assert.equal(volumeToGain(50), 0.25);
  assert.equal(volumeToGain(1000), 1);
  assert.equal(volumeToGain(-3), 0);
  assert.equal(volumeToGain(NaN), 0);
});

test('settings read from storage are sane', () => {
  const defaults = { sound: true, volume: 70, vibrate: true, notify: false, wake: true };
  assert.deepEqual(reviveSettings(null), defaults);
  assert.deepEqual(reviveSettings('loud'), defaults);
  assert.deepEqual(reviveSettings({ sound: 'yes', volume: 'max', notify: 1 }), defaults);
  assert.deepEqual(reviveSettings({ sound: false, volume: 30, vibrate: false, notify: true, wake: false }), { sound: false, volume: 30, vibrate: false, notify: true, wake: false });
  assert.equal(reviveSettings({ volume: 0 }).volume, 10);
  assert.equal(reviveSettings({ volume: 999 }).volume, 100);
  assert.equal(reviveSettings({ volume: 44 }).volume, 40);
});

test('the module does not touch the page until the tool is opened', () => {
  assert.equal(inspectEngine(), null);
});

test('strings: every language has its own words and keeps the placeholders usable', () => {
  assert.equal(strings.en.comingSoon, undefined);
  for (const lang of LANG_CODES) {
    const s = strings[lang];
    assert.ok(s.name && s.description && s.keywords, lang);
    assert.ok(s.keywords.split(',').length >= 5, `${lang} keywords`);
    for (const key of ['endsAt', 'finishedAt']) assert.match(s[key], /\{time\}/, `${lang}.${key}`);
    assert.match(s.lapN, /\{n\}/, lang);
    assert.match(s.saidLap, /\{n\}.*\{time\}/, lang);
    // Pause and the shared word for "stop" must not be the same button label twice.
    assert.notEqual(s.pause, s.resume, lang);
    assert.notEqual(s.fastest, s.slowest, lang);
    assert.notEqual(s.modeTimer, s.modeStopwatch, lang);
    if (lang !== 'en') {
      // Not left in English (French "Pause", "Volume" and "Total" really are the same words).
      for (const key of ['timeUp', 'timeLeft', 'stopAlarm', 'keepOpenHint', 'noLaps', 'notifyBlocked', 'quickStart', 'addMinute']) {
        assert.notEqual(s[key], strings.en[key], `${lang}.${key}`);
      }
    }
  }
});

// =================================================================== browser ==

const T0 = Date.UTC(2026, 2, 1, 9, 0, 0); // 09:00 UTC on 1 March 2026
const BASE_TITLE = 'Timer and stopwatch — Benri';

// innerText without the invisible marks that keep a clock time in one piece in
// right-to-left sentences, and with every kind of space made ordinary.
const tidy = (text) => text.replace(/[\u2068\u2069]/g, '').replace(/\s+/g, ' ').trim();
const clean = async (locator) => tidy(await locator.innerText());
const sideways = (page) => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
const tm = (page, name) => page.locator(`[data-tm="${name}"]`);
const engine = (page) => page.evaluate(async () => (await import('./tools/timer/tool.js')).inspectEngine());
const count = (page, name) => page.evaluate((key) => (window[key] instanceof Set ? window[key].size : window[key]), name);
const state = (page) => tm(page, 'timer').getAttribute('data-state');
const said = (page) => page.locator('#tool-timer [role="status"]').innerText();
const modeLabel = (page, index) => page.locator('#tool-timer .segmented label').nth(index);
const hop = async (page, toolId, selector) => {
  await page.evaluate((id) => {
    location.hash = `#/${id}`;
  }, toolId);
  await page.waitForSelector(selector);
};
// Fills all three boxes. Playwright's fill() also fires "change", as leaving the
// box would, so the boxes are tidied after each one (90 minutes becomes 1 h 30).
const setBoxes = async (page, { h = '0', m = '0', s = '0' }) => {
  await tm(page, 'box-h').fill(h);
  await tm(page, 'box-m').fill(m);
  await tm(page, 'box-s').fill(s);
};
// Types into one box the way a person does: the focus stays in the box, so
// nothing is tidied until they leave it.
const typeIn = async (page, name, text) => {
  await tm(page, name).focus();
  await page.keyboard.press('ControlOrMeta+A');
  await page.keyboard.type(text);
};

// Counts what the tool does to the outside world, independently of the tool:
// alarm loops started, one-off sounds played, intervals alive.
function spies() {
  window.__loops = 0;
  window.__plays = 0;
  window.__intervals = new Set();
  if (window.AudioBufferSourceNode) {
    const start = AudioBufferSourceNode.prototype.start;
    AudioBufferSourceNode.prototype.start = function spy(...args) {
      if (this.loop) window.__loops += 1;
      else window.__plays += 1;
      return start.apply(this, args);
    };
  }
  const set = window.setInterval;
  const clear = window.clearInterval;
  window.setInterval = (...args) => {
    const id = set(...args);
    window.__intervals.add(id);
    return id;
  };
  window.clearInterval = (id) => {
    window.__intervals.delete(id);
    return clear(id);
  };
}

/**
 * Opens the timer. With `clock: true` the page runs on Playwright's fake clock,
 * frozen at 09:00:10: time only moves when the test says so.
 */
async function setup({ clock = false, init = [], ...options } = {}) {
  const site = await open({ ...options, contextOptions: { timezoneId: 'UTC', ...options.contextOptions } });
  for (const script of init) await site.context.addInitScript(script);
  if (clock) await site.page.clock.install({ time: T0 });
  else await site.context.addInitScript(spies);
  if (clock) await site.context.addInitScript(spies);
  await site.goto('timer');
  if (clock) await site.page.clock.pauseAt(T0 + 10 * SECOND);
  return site;
}

test('timer: counts down from the clock, pauses, adds a minute, rings once and gives the title back', async () => {
  const site = await setup({ clock: true });
  const { page } = site;
  try {
    assert.equal(await tm(page, 'display').innerText(), '05:00');
    assert.equal(await clean(page.locator('#tool-timer .tm-status').first()), 'Duration');
    assert.equal(await state(page), 'idle');
    assert.equal(await page.title(), BASE_TITLE);
    assert.equal(await tm(page, 'go').innerText(), 'Start');
    assert.equal(await tm(page, 'reset').isVisible(), false);
    assert.equal(await tm(page, 'box-m').getAttribute('inputmode'), 'numeric');
    assert.equal(await tm(page, 'box-m').getAttribute('type'), 'text');

    // The read-out follows the boxes as they are typed in.
    await setBoxes(page, { m: '2', s: '30' });
    assert.equal(await tm(page, 'display').innerText(), '02:30');

    await tm(page, 'go').click(); // 09:00:10
    assert.equal(await state(page), 'running');
    assert.equal(await tm(page, 'display').innerText(), '02:30');
    assert.equal(await clean(page.locator('#tool-timer .tm-status').first()), 'Time left');
    assert.equal(await clean(tm(page, 'meta')), 'Ends at 9:02 AM');
    assert.equal(await page.title(), `02:30 · ${BASE_TITLE}`);
    assert.equal(await tm(page, 'setup').isVisible(), false);
    assert.equal(await tm(page, 'go').innerText(), 'Pause');
    assert.equal(await count(page, '__loops'), 0);

    await page.clock.runFor(1000);
    assert.equal(await tm(page, 'display').innerText(), '02:29');
    assert.equal(await said(page), 'Timer started');

    // A minute passes with the lid closed: timers fire once, not 300 times.
    await page.clock.fastForward(60 * SECOND);
    assert.equal(await tm(page, 'display').innerText(), '01:29');
    assert.equal(await page.title(), `01:29 · ${BASE_TITLE}`);
    // 61 of 150 seconds: 40.7 %, reported in steps of five.
    assert.equal(await page.locator('#tool-timer [role="progressbar"]').getAttribute('aria-valuenow'), '40');
    assert.equal(await page.locator('#tool-timer [role="progressbar"]').getAttribute('aria-label'), 'Time elapsed');

    // Pause: the title is given back, nothing ticks, time does not pass.
    await tm(page, 'go').click();
    assert.equal(await state(page), 'paused');
    assert.equal(await clean(page.locator('#tool-timer .tm-status').first()), 'Paused');
    assert.equal(await page.title(), BASE_TITLE);
    assert.equal(await tm(page, 'go').innerText(), 'Resume');
    await page.clock.runFor(50);
    assert.equal(await said(page), 'Timer paused');
    assert.equal((await engine(page)).interval, false);
    assert.equal((await engine(page)).deadline, false);
    await page.clock.fastForward(10 * MINUTE);
    assert.equal(await tm(page, 'display').innerText(), '01:29');

    await tm(page, 'go').click(); // resume at 09:11:11.05
    assert.equal(await state(page), 'running');
    await tm(page, 'add').click();
    assert.equal(await tm(page, 'display').innerText(), '02:29');
    await page.clock.runFor(50);
    assert.equal(await said(page), '1 minute added');

    // 148.95 s are left. Jump to within a second of the end, then let it run out.
    await page.clock.fastForward(148 * SECOND);
    assert.equal(await tm(page, 'display').innerText(), '00:01');
    assert.equal(await state(page), 'running');
    await page.clock.runFor(1000);

    assert.equal(await state(page), 'done');
    assert.equal(await tm(page, 'display').innerText(), '00:00');
    assert.equal(await clean(page.locator('#tool-timer .tm-status').first()), 'Time is up');
    assert.equal(await clean(tm(page, 'meta')), 'Finished at 9:13 AM'); // 09:11:11 + 89 s + 60 s = 09:13:40
    assert.equal(await tm(page, 'timer').getAttribute('data-ringing'), 'true');
    assert.equal(await page.title(), `Time is up · ${BASE_TITLE}`);
    assert.equal(await said(page), 'Time is up');
    assert.equal(await page.locator('#tool-timer [role="progressbar"]').getAttribute('aria-valuenow'), '100');
    assert.equal(await count(page, '__loops'), 1);
    assert.deepEqual(
      await page.locator('#tool-timer .tm-main').first().locator('button:visible').allInnerTexts(),
      ['Stop alarm', 'Restart', 'Reset'],
    );
    let e = await engine(page);
    assert.deepEqual([e.status, e.ringing, e.rings, e.loop, e.interval, e.banner], ['done', true, 1, true, true, false]);

    // Stop alarm: quiet at once, and the focus lands on the status line, not
    // on Restart, so a second press of Enter cannot start the timer again.
    await tm(page, 'stop-alarm').focus();
    await page.keyboard.press('Enter');
    e = await engine(page);
    assert.deepEqual([e.status, e.ringing, e.loop, e.interval], ['done', false, false, false]);
    assert.equal(await tm(page, 'stop-alarm').isVisible(), false);
    assert.equal(await tm(page, 'timer').getAttribute('data-ringing'), 'false');
    assert.match(await page.evaluate(() => document.activeElement.className), /tm-status/);
    await page.keyboard.press('Enter');
    assert.equal(await state(page), 'done');
    await page.clock.runFor(50);
    assert.equal(await said(page), 'Alarm stopped');
    assert.equal(await count(page, '__loops'), 1);

    // Restart runs the 2:30 that was asked for, without the extra minute.
    await tm(page, 'restart').click();
    assert.equal(await state(page), 'running');
    assert.equal(await tm(page, 'display').innerText(), '02:30');

    await tm(page, 'reset').click();
    assert.equal(await state(page), 'idle');
    assert.equal(await tm(page, 'display').innerText(), '02:30');
    assert.deepEqual([await tm(page, 'box-h').inputValue(), await tm(page, 'box-m').inputValue(), await tm(page, 'box-s').inputValue()], ['0', '2', '30']);
    assert.equal(await page.title(), BASE_TITLE);
    assert.equal(await clean(tm(page, 'meta')), '');
    assert.equal(await page.locator('#tool-timer [role="progressbar"]').getAttribute('aria-valuenow'), '0');
    e = await engine(page);
    assert.deepEqual([e.status, e.interval, e.deadline, e.loop], ['idle', false, false, false]);
    assert.equal(await count(page, '__loops'), 1);
    assert.deepEqual(site.errors, []);
  } finally {
    await site.close();
  }
});

test('timer: the alarm goes quiet by itself after a minute', async () => {
  const site = await setup({ clock: true });
  const { page } = site;
  try {
    await setBoxes(page, { s: '3' });
    await tm(page, 'box-s').press('Enter'); // Enter in a box starts the timer
    assert.equal(await state(page), 'running');
    await page.clock.runFor(3000);
    assert.equal(await state(page), 'done');
    assert.equal((await engine(page)).ringing, true);
    assert.equal(await count(page, '__loops'), 1);

    await page.clock.runFor(59 * SECOND);
    assert.equal((await engine(page)).ringing, true);
    await page.clock.runFor(1200);
    const e = await engine(page);
    assert.deepEqual([e.status, e.ringing, e.loop, e.interval], ['done', false, false, false]);
    assert.equal(await tm(page, 'stop-alarm').isVisible(), false);
    assert.equal(await tm(page, 'restart').isVisible(), true);
    assert.equal(await clean(page.locator('#tool-timer .tm-status').first()), 'Time is up');
    assert.equal(await clean(tm(page, 'meta')), 'Finished at 9:00 AM');
    assert.equal(await count(page, '__loops'), 1);
    assert.deepEqual(site.errors, []);
  } finally {
    await site.close();
  }
});

test('timer: a finish noticed long after the end time is shown, quietly', async () => {
  const site = await setup({ clock: true });
  const { page } = site;
  try {
    await tm(page, 'preset').first().click(); // 1 minute, ends 09:01:10
    assert.equal(await tm(page, 'display').innerText(), '01:00');
    // The laptop sleeps for two hours; on waking, each timer fires once.
    await page.clock.pauseAt(T0 + 2 * HOUR);
    assert.equal(await state(page), 'done');
    assert.equal(await clean(tm(page, 'meta')), 'Finished at 9:01 AM'); // when it ended, not when it was noticed
    const e = await engine(page);
    assert.deepEqual([e.rings, e.ringing, e.loop, e.interval], [1, false, false, false]);
    assert.equal(await count(page, '__loops'), 0);
    assert.equal(await tm(page, 'stop-alarm').isVisible(), false);
    assert.deepEqual(site.errors, []);
  } finally {
    await site.close();
  }
});

test('timer: keeps running on other pages — title, one alarm, a way to stop it, no leftover intervals', async () => {
  const site = await setup(); // real time: an eight-second timer
  const { page } = site;
  try {
    assert.equal(await count(page, '__intervals'), 0);
    await setBoxes(page, { s: '8' });
    await tm(page, 'go').click();
    assert.equal(await count(page, '__intervals'), 1);

    for (let trip = 0; trip < 2; trip += 1) {
      await hop(page, 'text-counter', '#tool-text-counter textarea');
      await page.waitForFunction(() => /^00:0\d · Text counter — Benri$/.test(document.title));
      assert.equal((await engine(page)).views, 0);
      assert.equal(await count(page, '__intervals'), 1);
      assert.equal(await page.locator('#tool-timer').count(), 0);
      await hop(page, 'timer', '[data-tm="display"]');
      assert.match(await tm(page, 'display').innerText(), /^00:0\d$/);
      assert.equal(await state(page), 'running');
      assert.equal((await engine(page)).views, 1);
      assert.equal(await count(page, '__intervals'), 1);
    }

    // Away from the timer when it ends: a bar on that page says so.
    await hop(page, 'text-counter', '#tool-text-counter textarea');
    const banner = page.locator('.tm-banner');
    await banner.waitFor({ timeout: 20000 });
    assert.equal(await banner.getAttribute('role'), 'alert');
    assert.match(await clean(banner), /^Time is up Finished at \d{1,2}:\d{2} [AP]M Stop alarm Open timer$/);
    assert.equal(await banner.locator('a').getAttribute('href'), '#/timer');
    assert.equal(await page.title(), 'Time is up · Text counter — Benri');
    assert.equal(await count(page, '__loops'), 1);
    let e = await engine(page);
    assert.deepEqual([e.status, e.ringing, e.rings, e.loop, e.views], ['done', true, 1, true, 0]);
    assert.equal(await count(page, '__intervals'), 1);
    assert.ok((await sideways(page)) <= 0);

    await banner.locator('button').click();
    await page.waitForFunction(() => !document.querySelector('.tm-banner'));
    assert.equal(await page.title(), 'Text counter — Benri');
    e = await engine(page);
    assert.deepEqual([e.ringing, e.loop, e.interval, e.deadline], [false, false, false, false]);
    assert.equal(await count(page, '__intervals'), 0);
    assert.equal(await count(page, '__loops'), 1);

    // Back on the timer page the finished timer is waiting, already quiet.
    await hop(page, 'timer', '[data-tm="display"]');
    assert.equal(await state(page), 'done');
    assert.equal(await tm(page, 'stop-alarm').isVisible(), false);
    assert.equal(await tm(page, 'restart').isVisible(), true);
    assert.equal(await page.title(), `Time is up · ${BASE_TITLE}`);
    await tm(page, 'reset').click();
    assert.equal(await page.title(), BASE_TITLE);
    assert.equal(await count(page, '__intervals'), 0);
    assert.deepEqual(site.errors, []);
  } finally {
    await site.close();
  }
});

test('timer: leaving and coming back many times never doubles the alarm', async () => {
  const site = await setup({ clock: true });
  const { page } = site;
  try {
    await tm(page, 'preset').first().click(); // 1 minute
    for (let trip = 0; trip < 5; trip += 1) {
      await hop(page, trip % 2 ? 'unit-converter' : 'text-counter', trip % 2 ? '#tool-unit-converter > *' : '#tool-text-counter textarea');
      // The countdown is in the new page's title at once.
      assert.match(await page.title(), /^01:00 · (Unit converter|Text counter) — Benri$/);
      let e = await engine(page);
      assert.deepEqual([e.status, e.views, e.interval, e.deadline], ['running', 0, true, true]);
      await hop(page, 'timer', '[data-tm="display"]');
      e = await engine(page);
      assert.deepEqual([e.status, e.views, e.interval, e.deadline], ['running', 1, true, true]);
      assert.equal(await page.title(), `01:00 · ${BASE_TITLE}`);
    }
    // A language switch mounts the page again as well.
    await page.selectOption('#lang-select', 'de');
    await page.waitForFunction(() => document.documentElement.lang === 'de');
    await page.waitForSelector('[data-tm="display"]');
    assert.equal(await page.title(), '01:00 · Timer und Stoppuhr — Benri');
    assert.equal((await engine(page)).views, 1);

    await page.clock.fastForward(MINUTE);
    assert.equal(await state(page), 'done');
    await page.clock.runFor(2000);
    const e = await engine(page);
    assert.deepEqual([e.rings, e.ringing, e.views, e.interval, e.banner], [1, true, 1, true, false]);
    assert.equal(await count(page, '__loops'), 1);
    assert.equal(await page.locator('.tm-banner').count(), 0);
    assert.equal(await clean(page.locator('#tool-timer .tm-status').first()), 'Die Zeit ist um');
    await tm(page, 'stop-alarm').click();
    assert.equal((await engine(page)).interval, false);
    assert.equal(await count(page, '__loops'), 1);
    assert.deepEqual(site.errors, []);
  } finally {
    await site.close();
  }
});

test('timer: time is up while the stopwatch is showing — nothing moves, a bar offers the stop button', async () => {
  const site = await setup({ clock: true });
  const { page } = site;
  const banner = page.locator('.tm-banner');
  const checkedMode = () => page.locator('#tool-timer .segmented input:checked').getAttribute('value');
  try {
    await setBoxes(page, { s: '2' });
    await tm(page, 'go').click();
    await modeLabel(page, 1).click();
    await tm(page, 'watch-go').click();
    await tm(page, 'lap').focus();
    assert.equal(await tm(page, 'timer-view').isVisible(), false);
    assert.equal(await banner.count(), 0);

    await page.clock.runFor(2100);
    // The stopwatch stays where it is: a thumb on its way to "Lap" still lands on "Lap".
    assert.equal(await tm(page, 'watch-view').isVisible(), true);
    assert.equal(await tm(page, 'timer-view').isVisible(), false);
    assert.equal(await checkedMode(), 'stopwatch');
    assert.equal(await page.evaluate(() => document.activeElement.dataset.tm), 'lap');
    await page.keyboard.press('Enter');
    assert.equal(await page.locator('.tm-laps tbody tr').count(), 1);
    // The alarm rings, and the bar at the bottom says why and how to stop it.
    assert.equal(await banner.getAttribute('role'), 'alert');
    assert.match(await clean(banner), /^Time is up Finished at 9:00 AM Stop alarm Open timer$/);
    assert.equal(await page.title(), `Time is up · ${BASE_TITLE}`);
    let e = await engine(page);
    assert.deepEqual([e.status, e.ringing, e.rings, e.loop, e.views, e.banner], ['done', true, 1, true, 1, true]);
    assert.equal(await count(page, '__loops'), 1);

    // "Open timer" turns the page over to the timer, where the alarm is still ringing.
    await banner.locator('a').click();
    assert.equal(await banner.count(), 0);
    assert.equal(await tm(page, 'timer-view').isVisible(), true);
    assert.equal(await tm(page, 'watch-view').isVisible(), false);
    assert.equal(await checkedMode(), 'timer');
    assert.equal(await tm(page, 'stop-alarm').isVisible(), true);
    assert.match(await page.evaluate(() => document.activeElement.className), /tm-status/);
    assert.match(await page.evaluate(() => location.hash), /^#\/timer$/);
    // Going back to the stopwatch while it still rings brings the bar back.
    await modeLabel(page, 1).click();
    assert.equal(await banner.count(), 1);
    assert.equal((await engine(page)).ringing, true);
    // Stopping the alarm from the bar leaves the stopwatch as it was: still running.
    await banner.locator('button').click();
    assert.equal(await banner.count(), 0);
    assert.equal(await tm(page, 'watch-view').isVisible(), true);
    assert.equal(await tm(page, 'watch-go').innerText(), 'Stop');
    assert.equal(await page.title(), BASE_TITLE);
    e = await engine(page);
    assert.deepEqual([e.ringing, e.loop, e.interval, e.banner], [false, false, false, false]);
    assert.equal(await count(page, '__loops'), 1);
    await tm(page, 'watch-go').click();
    assert.equal(await tm(page, 'watch-display').innerText(), '00:02.10');

    // The alarm rings itself out unanswered: the bar stays until it is closed,
    // or until the person turns to the timer and sees for themselves.
    await modeLabel(page, 0).click();
    await tm(page, 'restart').click();
    await modeLabel(page, 1).click();
    await page.clock.runFor(63 * SECOND);
    e = await engine(page);
    assert.deepEqual([e.status, e.ringing, e.interval, e.banner], ['done', false, false, true]);
    assert.deepEqual(await banner.locator('.btn').allInnerTexts(), ['Close', 'Open timer']);
    await modeLabel(page, 0).click();
    assert.equal(await banner.count(), 0);
    assert.equal(await tm(page, 'stop-alarm').isVisible(), false);
    assert.equal(await tm(page, 'restart').isVisible(), true);
    await modeLabel(page, 1).click();
    assert.equal(await banner.count(), 0); // seen: it does not come back

    // The timer ends on another page, and "Open timer" is pressed there: the
    // page was left on the stopwatch, but it opens on the timer.
    await modeLabel(page, 0).click();
    await tm(page, 'restart').click();
    await modeLabel(page, 1).click();
    assert.equal(await page.evaluate(() => localStorage.getItem('benri:timer:mode')), '"stopwatch"');
    await hop(page, 'text-counter', '#tool-text-counter textarea');
    await page.clock.runFor(2100);
    await banner.locator('a').click();
    await page.waitForSelector('[data-tm="stop-alarm"]');
    assert.equal(await tm(page, 'timer-view').isVisible(), true);
    assert.equal(await tm(page, 'watch-view').isVisible(), false);
    assert.equal(await checkedMode(), 'timer');
    assert.equal(await banner.count(), 0);
    assert.equal(await count(page, '__loops'), 3); // one alarm for each of the three timers, never two at once
    await tm(page, 'stop-alarm').click();
    // That was for once: afterwards the page opens where it was left again.
    await modeLabel(page, 1).click();
    await hop(page, 'text-counter', '#tool-text-counter textarea');
    await hop(page, 'timer', '[data-tm="watch-display"]');
    assert.equal(await tm(page, 'watch-view').isVisible(), true);
    assert.equal(await banner.count(), 0);
    assert.deepEqual(site.errors, []);
  } finally {
    await site.close();
  }
});

test('timer: survives a reload — running, paused, and ended while the page was closed', async () => {
  const site = await setup();
  const { page } = site;
  const reload = async () => {
    await page.reload();
    await page.waitForSelector('[data-tm="display"]');
  };
  try {
    await page.locator('[data-tm="preset"][data-minutes="10"]').click();
    await reload();
    assert.equal(await state(page), 'running');
    assert.match(await tm(page, 'display').innerText(), /^(10:00|09:5\d)$/);
    assert.match(await page.title(), /^(10:00|09:5\d) · Timer and stopwatch — Benri$/);
    assert.match(await clean(tm(page, 'meta')), /^Ends at \d{1,2}:\d{2} [AP]M$/);
    // Nothing has been pressed on this page yet, so the browser may refuse to
    // play sound. The first click anywhere unlocks it again.
    let e = await engine(page);
    assert.deepEqual([e.status, e.interval, e.deadline, e.audio, e.unlocking], ['running', true, true, 'none', true]);
    await page.locator('h1').click();
    await page.waitForFunction(async () => {
      const s = (await import('./tools/timer/tool.js')).inspectEngine();
      return s.audio === 'running' && s.unlocking === false;
    });

    await tm(page, 'go').click();
    const left = await tm(page, 'display').innerText();
    await reload();
    assert.equal(await state(page), 'paused');
    assert.equal(await tm(page, 'display').innerText(), left);
    assert.equal(await tm(page, 'go').innerText(), 'Resume');
    assert.equal(await page.title(), BASE_TITLE);

    // The end time passed 95 seconds ago, while the page was closed.
    const endedAt = await page.evaluate(() => {
      const end = Date.now() - 95000;
      localStorage.setItem('benri:timer:timer', JSON.stringify({ status: 'running', set: 600000, total: 600000, endAt: end, remaining: 0, finishedAt: 0, seen: true }));
      return end;
    });
    await reload();
    assert.equal(await state(page), 'done');
    assert.equal(await tm(page, 'display').innerText(), '00:00');
    assert.equal(await clean(page.locator('#tool-timer .tm-status').first()), 'Time is up');
    const expected = tidy(new Intl.DateTimeFormat('en', { hour: 'numeric', minute: '2-digit', timeZone: 'UTC' }).format(endedAt));
    assert.equal(await clean(tm(page, 'meta')), `Finished at ${expected}`);
    // Shown, not sounded: nobody is expecting an alarm when they open the page.
    e = await engine(page);
    assert.deepEqual([e.status, e.ringing, e.rings, e.loop, e.interval, e.banner], ['done', false, 0, false, false, false]);
    assert.equal(await count(page, '__loops'), 0);
    assert.equal(await tm(page, 'stop-alarm').isVisible(), false);
    assert.equal(await tm(page, 'restart').isVisible(), true);

    // Rubbish in storage: a clean start.
    await page.evaluate(() => {
      localStorage.setItem('benri:timer:timer', '{"status":"running","endAt":"soon"');
      localStorage.setItem('benri:timer:stopwatch', '[1,2,3]');
      localStorage.setItem('benri:timer:settings', '"loud"');
      localStorage.setItem('benri:timer:mode', '"sideways"');
    });
    await reload();
    assert.equal(await state(page), 'idle');
    assert.equal(await tm(page, 'display').innerText(), '05:00');
    assert.equal(await tm(page, 'sound').isChecked(), true);
    assert.deepEqual(site.errors, []);
  } finally {
    await site.close();
  }
});

test('stopwatch: survives a reload, running and stopped', async () => {
  const site = await setup();
  const { page } = site;
  const reload = async () => {
    await page.reload();
    await page.waitForSelector('[data-tm="watch-display"]');
  };
  const centis = async () => {
    const [m, s, c] = (await tm(page, 'watch-display').innerText()).split(/[:.]/).map(Number);
    return (m * 60 + s) * 100 + c;
  };
  try {
    await modeLabel(page, 1).click();
    await tm(page, 'watch-go').click();
    await page.waitForTimeout(350);
    await tm(page, 'lap').click();
    const lapText = await page.locator('.tm-laps tbody tr').first().locator('td').first().innerText();
    const before = await centis();
    await reload();
    // Still the stopwatch view, still running, same lap.
    assert.equal(await tm(page, 'watch-view').isVisible(), true);
    assert.equal(await tm(page, 'watch-go').innerText(), 'Stop');
    assert.ok((await centis()) > before);
    assert.equal(await page.locator('.tm-laps tbody tr').count(), 1);
    assert.equal(await page.locator('.tm-laps tbody tr').first().locator('td').first().innerText(), lapText);

    await tm(page, 'watch-go').click();
    const stoppedAt = await tm(page, 'watch-display').innerText();
    await reload();
    assert.equal(await tm(page, 'watch-display').innerText(), stoppedAt);
    assert.equal(await clean(page.locator('#tool-timer .tm-status').nth(1)), 'Stopped');
    assert.equal(await tm(page, 'watch-go').innerText(), 'Resume');
    assert.deepEqual(site.errors, []);
  } finally {
    await site.close();
  }
});

test('stopwatch: laps, fastest and slowest in words, copy for a spreadsheet', async () => {
  const site = await setup({ clock: true, contextOptions: { permissions: ['clipboard-read', 'clipboard-write'] } });
  const { page } = site;
  try {
    await modeLabel(page, 1).click();
    assert.equal(await tm(page, 'watch-display').innerText(), '00:00.00');
    assert.equal(await clean(page.locator('#tool-timer .tm-status').nth(1)), 'Elapsed time');
    assert.equal(await tm(page, 'watch-go').innerText(), 'Start');
    assert.equal(await tm(page, 'lap').isDisabled(), true);
    assert.equal(await tm(page, 'watch-reset').isDisabled(), true);
    assert.equal(await tm(page, 'copy-laps').isDisabled(), true);
    assert.match(await clean(tm(page, 'laps')), /No laps yet\. Press Lap while the stopwatch is running\./);
    assert.equal(await page.locator('.tm-laps').isVisible(), false);

    await tm(page, 'watch-go').click();
    assert.equal(await tm(page, 'watch-go').innerText(), 'Stop');
    assert.equal(await tm(page, 'watch-reset').isDisabled(), true); // not while it runs
    for (const ms of [12340, 9870, 15010, 9990]) {
      await page.clock.runFor(ms);
      await tm(page, 'lap').click();
    }
    await page.clock.runFor(50);
    assert.equal(await said(page), 'Lap 4: 00:09.99');
    assert.equal(await page.title(), BASE_TITLE); // the stopwatch leaves the title alone

    const rows = page.locator('.tm-laps tbody tr');
    assert.deepEqual(await page.locator('.tm-laps thead th').allInnerTexts(), ['Lap', 'Lap time', 'Total']);
    assert.deepEqual(
      await rows.evaluateAll((trs) => trs.map((tr) => [...tr.children].map((cell) => cell.innerText.replace(/\s+/g, ' ').trim()))),
      [
        ['4', '00:09.99', '00:47.21'],
        ['3', 'Slowest 00:15.01', '00:37.22'],
        ['2', 'Fastest 00:09.87', '00:22.21'],
        ['1', '00:12.34', '00:12.34'],
      ],
    );
    assert.equal(await rows.nth(1).getAttribute('data-mark'), 'slowest');
    assert.equal(await rows.nth(2).getAttribute('data-mark'), 'fastest');
    // The lap being timed now. While it runs the read-out is repainted once a
    // frame, so it may be up to a frame (16 ms) behind the clock…
    await page.clock.runFor(2950);
    assert.match(await clean(tm(page, 'current-lap')), /^Lap 5 00:0(2\.9[89]|3\.00)$/);
    assert.match(await tm(page, 'watch-display').innerText(), /^00:50\.(19|20|21)$/);

    // …and stopping it shows the exact time.
    await tm(page, 'watch-go').click(); // stop
    assert.equal(await clean(tm(page, 'current-lap')), 'Lap 5 00:03.00');
    assert.equal(await tm(page, 'watch-display').innerText(), '00:50.21');
    assert.equal(await tm(page, 'watch-go').innerText(), 'Resume');
    assert.equal(await clean(page.locator('#tool-timer .tm-status').nth(1)), 'Stopped');
    assert.equal(await tm(page, 'lap').isDisabled(), true);
    await page.clock.fastForward(5 * MINUTE);
    assert.equal(await tm(page, 'watch-display').innerText(), '00:50.21');

    await tm(page, 'copy-laps').click();
    let copied = '';
    for (let i = 0; i < 40 && !copied; i += 1) {
      copied = await page.evaluate(() => navigator.clipboard.readText());
      if (!copied) await new Promise((resolve) => setTimeout(resolve, 50));
    }
    assert.equal(copied, 'Lap\tLap time\tTotal\n1\t00:12.34\t00:12.34\n2\t00:09.87\t00:22.21\n3\t00:15.01\t00:37.22\n4\t00:09.99\t00:47.21');

    await tm(page, 'watch-go').click(); // resume: carries on from 50.21
    await page.clock.runFor(1000);
    await tm(page, 'watch-go').click();
    assert.equal(await tm(page, 'watch-display').innerText(), '00:51.21');

    // Reset with the keyboard: the focus moves to the status line, away from
    // the now disabled button.
    await tm(page, 'watch-reset').focus();
    await page.keyboard.press('Enter');
    assert.equal(await tm(page, 'watch-display').innerText(), '00:00.00');
    assert.equal(await page.locator('.tm-laps').isVisible(), false);
    assert.equal(await tm(page, 'copy-laps').isDisabled(), true);
    assert.equal(await clean(tm(page, 'current-lap')), '');
    assert.match(await page.evaluate(() => document.activeElement.className), /tm-status/);
    await page.clock.runFor(50);
    assert.equal(await said(page), 'Stopwatch reset');
    assert.deepEqual(site.errors, []);
  } finally {
    await site.close();
  }
});

test('time boxes: empty, invalid, more than 59, fractions and huge values', async () => {
  const site = await setup();
  const { page } = site;
  const boxes = async () => [await tm(page, 'box-h').inputValue(), await tm(page, 'box-m').inputValue(), await tm(page, 'box-s').inputValue()];
  const text = () => clean(page.locator('#tool-timer'));
  try {
    // Nothing set: a neutral read-out and a hint, no error.
    await setBoxes(page, { h: '', m: '', s: '' });
    assert.equal(await tm(page, 'display').innerText(), '00:00');
    assert.equal(await tm(page, 'go').isDisabled(), true);
    assert.match(await text(), /Set a time longer than zero to start\./);
    assert.equal(await page.locator('#tool-timer [aria-invalid]').count(), 0);
    await tm(page, 'box-m').press('Enter');
    assert.equal(await state(page), 'idle');

    // Not a number: said next to the boxes, and nothing can be started.
    await tm(page, 'box-m').fill('abc');
    assert.equal(await tm(page, 'box-m').getAttribute('aria-invalid'), 'true');
    const errorId = await tm(page, 'box-m').getAttribute('aria-describedby');
    assert.equal(await clean(page.locator(`#${errorId}`)), 'Use numbers only, for example 5 or 1.5.');
    assert.equal(await tm(page, 'display').innerText(), '--:--');
    assert.equal(await tm(page, 'go').isDisabled(), true);
    assert.doesNotMatch(await text(), /NaN|undefined|\bnull\b|Infinity/);
    await tm(page, 'box-m').fill('-5');
    assert.equal(await tm(page, 'box-m').getAttribute('aria-invalid'), 'true');
    await tm(page, 'box-m').press('Enter');
    assert.equal(await state(page), 'idle');

    // 90 minutes is an hour and a half; leaving the box tidies it.
    await tm(page, 'box-m').fill('90');
    assert.equal(await tm(page, 'box-m').getAttribute('aria-invalid'), null);
    assert.equal(await page.locator(`#${errorId}`).isVisible(), false);
    assert.equal(await tm(page, 'display').innerText(), '01:30:00');
    await tm(page, 'box-m').press('Tab');
    assert.deepEqual(await boxes(), ['1', '30', '0']);

    // A minute and a half, typed as a fraction. The box is left alone while it
    // is being typed in, and tidied when the person moves on.
    await setBoxes(page, {});
    await typeIn(page, 'box-m', '1.5');
    assert.equal(await tm(page, 'display').innerText(), '01:30');
    assert.deepEqual(await boxes(), ['0', '1.5', '0']);
    await page.keyboard.press('Tab');
    assert.deepEqual(await boxes(), ['0', '1', '30']);
    // Where a comma is the decimal mark, people type "1,5": read the same.
    await typeIn(page, 'box-m', '2,5');
    assert.equal(await tm(page, 'display').innerText(), '03:00'); // 2.5 min + the 30 s already there
    await page.keyboard.press('Tab');
    assert.deepEqual(await boxes(), ['0', '3', '0']);

    // Digits from other scripts and full-width digits are read as numbers.
    await setBoxes(page, { m: '١٥', s: '３０' });
    assert.equal(await tm(page, 'display').innerText(), '15:30');

    // Far too much: clamped to the longest timer there is.
    await typeIn(page, 'box-h', '500');
    assert.equal(await tm(page, 'display').innerText(), '99:59:59');
    await page.keyboard.press('Tab');
    assert.deepEqual(await boxes(), ['99', '59', '59']);
    await tm(page, 'go').click();
    assert.equal(await state(page), 'running');
    assert.match(await tm(page, 'display').innerText(), /^99:59:5\d$/);
    assert.equal(await tm(page, 'add').isDisabled(), true); // nothing can be added to the maximum
    assert.match(await clean(tm(page, 'meta')), /^Ends at [A-Z][a-z]{2},? \d{1,2}:\d{2} [AP]M$/); // days away: the weekday is given
    await tm(page, 'reset').click();

    // A preset wipes out a half-typed mistake.
    await tm(page, 'box-m').fill('x');
    await page.locator('[data-tm="preset"][data-minutes="3"]').click();
    assert.equal(await state(page), 'running');
    assert.match(await tm(page, 'display').innerText(), /^(03:00|02:59)$/);
    await tm(page, 'reset').click();
    assert.deepEqual(await boxes(), ['0', '3', '0']);
    assert.equal(await page.locator('#tool-timer [aria-invalid]').count(), 0);
    assert.equal(await page.locator(`#${errorId}`).isVisible(), false);
    // …also when the preset is the very duration the boxes were showing.
    await tm(page, 'box-m').fill('x');
    assert.equal(await tm(page, 'display').innerText(), '--:--');
    await page.locator('[data-tm="preset"][data-minutes="3"]').click();
    await tm(page, 'reset').click();
    assert.deepEqual(await boxes(), ['0', '3', '0']);
    assert.equal(await page.locator('#tool-timer [aria-invalid]').count(), 0);
    assert.equal(await page.locator(`#${errorId}`).isVisible(), false);
    assert.equal(await tm(page, 'display').innerText(), '03:00');
    assert.equal(await tm(page, 'go').isDisabled(), false);
    assert.deepEqual(site.errors, []);
  } finally {
    await site.close();
  }
});

test('keyboard: buttons work with Space and Enter, and no key is hijacked elsewhere', async () => {
  const site = await setup();
  const { page } = site;
  try {
    // Keys pressed with the focus on the page itself do nothing.
    await page.locator('h1').focus();
    for (const key of ['Space', 'Enter', 's', 'l', 'r']) await page.keyboard.press(key);
    assert.equal(await state(page), 'idle');

    await tm(page, 'go').focus();
    await page.keyboard.press('Space');
    assert.equal(await state(page), 'running');
    // The same button is now Pause and still has the focus.
    assert.equal(await page.evaluate(() => document.activeElement.dataset.tm), 'go');
    await page.keyboard.press('Enter');
    assert.equal(await state(page), 'paused');
    await page.keyboard.press('Tab'); // Add 1 minute
    await page.keyboard.press('Tab'); // Reset
    assert.equal(await page.evaluate(() => document.activeElement.dataset.tm), 'reset');
    await page.keyboard.press('Enter');
    assert.equal(await state(page), 'idle');
    // Reset has gone; the focus is on the status line, so pressing Enter again does not start anything.
    assert.match(await page.evaluate(() => document.activeElement.className), /tm-status/);
    await page.keyboard.press('Enter');
    await page.keyboard.press('Space');
    assert.equal(await state(page), 'idle');
    await page.keyboard.press('Tab');
    assert.equal(await page.evaluate(() => document.activeElement.dataset.tm), 'go');

    // Typing a space in a time box is just typing.
    await tm(page, 'box-m').focus();
    await page.keyboard.type('7 ');
    assert.equal(await state(page), 'idle');
    assert.equal(await tm(page, 'display').innerText(), '07:00');

    // The mode switch is a radio group: arrow keys move between the two.
    await page.locator('#tool-timer .segmented input:checked').focus();
    await page.keyboard.press('ArrowRight');
    assert.equal(await tm(page, 'watch-view').isVisible(), true);
    await page.keyboard.press('Tab');
    assert.equal(await page.evaluate(() => document.activeElement.dataset.tm), 'watch-go');
    await page.keyboard.press('Space');
    assert.equal(await tm(page, 'watch-go').innerText(), 'Stop');
    await page.keyboard.press('Tab');
    await page.keyboard.press('Enter'); // Lap
    assert.equal(await page.locator('.tm-laps tbody tr').count(), 1);

    // The ticking read-outs are not live regions; only the status line speaks.
    for (const name of ['display', 'watch-display']) {
      assert.equal(await tm(page, name).getAttribute('role'), 'timer');
      assert.equal(await tm(page, name).getAttribute('aria-live'), 'off');
    }
    assert.equal(await page.locator('#tool-timer [role="status"]').count(), 1);
    assert.equal(await page.locator('#tool-timer [aria-live="polite"], #tool-timer [aria-live="assertive"]').count(), 0);
    assert.deepEqual(site.errors, []);
  } finally {
    await site.close();
  }
});

test('sound: on by default, remembered when turned off, and the test button plays it once', async () => {
  const site = await setup({ clock: true });
  const { page } = site;
  try {
    assert.equal(await tm(page, 'sound').isChecked(), true);
    assert.equal(await tm(page, 'volume').inputValue(), '70');
    assert.equal(await tm(page, 'volume').getAttribute('aria-valuetext'), '70%');
    assert.equal((await engine(page)).audio, 'none'); // no audio machinery until a button asks for it

    await tm(page, 'test-sound').click();
    assert.equal(await count(page, '__plays'), 1);
    assert.equal(await count(page, '__loops'), 0);

    await tm(page, 'volume').focus();
    await page.keyboard.press('ArrowLeft');
    await page.keyboard.press('ArrowLeft');
    assert.equal(await tm(page, 'volume').inputValue(), '50');
    assert.equal(await tm(page, 'volume').getAttribute('aria-valuetext'), '50%');

    await tm(page, 'sound').uncheck();
    assert.equal(await tm(page, 'volume').isDisabled(), true);
    assert.equal(await tm(page, 'test-sound').isDisabled(), true);

    // With the sound off the timer still says, and shows, that the time is up.
    await setBoxes(page, { s: '2' });
    await tm(page, 'go').click();
    await page.clock.runFor(2100);
    assert.equal(await state(page), 'done');
    let e = await engine(page);
    assert.deepEqual([e.ringing, e.loop], [true, false]);
    assert.equal(await count(page, '__loops'), 0);
    assert.equal(await tm(page, 'stop-alarm').isVisible(), true);
    // Turning the sound on while it "rings" silently starts the alarm.
    await tm(page, 'sound').check();
    e = await engine(page);
    assert.deepEqual([e.ringing, e.loop], [true, true]);
    assert.equal(await count(page, '__loops'), 1);
    await tm(page, 'sound').uncheck();
    assert.equal((await engine(page)).loop, false);
    await tm(page, 'stop-alarm').click();

    await page.reload();
    await page.waitForSelector('[data-tm="display"]');
    assert.equal(await tm(page, 'sound').isChecked(), false);
    assert.equal(await tm(page, 'volume').inputValue(), '50');
    assert.deepEqual(
      await page.evaluate(() => JSON.parse(localStorage.getItem('benri:timer:settings'))),
      { sound: false, volume: 50, vibrate: true, notify: false, wake: true },
    );
    assert.deepEqual(site.errors, []);
  } finally {
    await site.close();
  }
});

// Listens to what actually reaches the loudspeaker: an analyser is tapped in
// wherever the tool connects something to the audio output, and the page
// itself notes, every 10 ms, how loud it is and which pitch is strongest.
function audioTap() {
  const connect = AudioNode.prototype.connect;
  const every = window.setInterval.bind(window); // the real one, not the counting stand-in
  let analyser = null;
  AudioNode.prototype.connect = function tapped(target, ...rest) {
    if (target instanceof AudioDestinationNode && !analyser) {
      analyser = this.context.createAnalyser();
      analyser.fftSize = 2048;
      analyser.smoothingTimeConstant = 0;
      connect.call(this, analyser);
    }
    return connect.call(this, target, ...rest);
  };
  // notes: the pitches heard, in order, as semitones above A4 (440 Hz).
  const ear = { notes: [], loudest: 0, peak: 0 };
  window.__ear = ear;
  every(() => {
    // A suspended audio context plays nothing (and its analyser stands still).
    if (!analyser || analyser.context.state !== 'running') {
      ear.peak = 0;
      return;
    }
    const wave = new Float32Array(analyser.fftSize);
    analyser.getFloatTimeDomainData(wave);
    let peak = 0;
    for (const v of wave) peak = Math.max(peak, Math.abs(v));
    ear.peak = peak;
    ear.loudest = Math.max(ear.loudest, peak);
    if (peak <= 0.05) return;
    const bins = new Float32Array(analyser.frequencyBinCount);
    analyser.getFloatFrequencyData(bins);
    let best = 0;
    for (let i = 1; i < bins.length; i += 1) if (bins[i] > bins[best]) best = i;
    const note = Math.round(12 * Math.log2((best * analyser.context.sampleRate) / analyser.fftSize / 440));
    if (ear.notes[ear.notes.length - 1] !== note) ear.notes.push(note);
  }, 10);
}

test('the alarm really sounds: the three notes reach the output, repeat, and stop with the button', async () => {
  const site = await setup({ init: [audioTap] });
  const { page } = site;
  const listen = async (ms) => {
    await page.evaluate(() => Object.assign(window.__ear, { notes: [], loudest: 0 }));
    await page.waitForTimeout(ms);
    return page.evaluate(() => ({ notes: window.__ear.notes, loudest: window.__ear.loudest }));
  };
  const quiet = () => page.waitForFunction(() => window.__ear.peak < 1e-4);
  try {
    // "Test sound" plays one round: A5, C sharp 6, E6 — an octave above concert A, then a major third, then a fifth.
    await tm(page, 'test-sound').click();
    const once = await listen(1800);
    assert.deepEqual(once.notes, [12, 16, 19]);
    // Volume 70 on a squared scale is a gain of 0.49; the notes peak below full scale, so nothing clips.
    assert.ok(once.loudest > 0.2 && once.loudest < 0.49, `peak ${once.loudest}`);
    await quiet();
    // Nothing more to play: the audio hardware is allowed to go back to sleep.
    await page.waitForFunction(async () => (await import('./tools/timer/tool.js')).inspectEngine().audio === 'suspended');

    // Quieter when the volume is turned down.
    await tm(page, 'volume').fill('30');
    await tm(page, 'test-sound').click();
    const soft = await listen(1000);
    assert.ok(soft.loudest > 0.02 && soft.loudest < 0.09, `peak ${soft.loudest} at volume 30`); // gain 0.09
    await quiet();

    // The real alarm: the same three notes, round after round, until it is stopped.
    await tm(page, 'volume').fill('100');
    await setBoxes(page, { s: '1' });
    await page.evaluate(() => Object.assign(window.__ear, { notes: [], loudest: 0 }));
    await tm(page, 'go').click();
    await page.waitForFunction(() => window.__ear.notes.length >= 6, null, { timeout: 10000 });
    const ringing = await page.evaluate(() => ({ notes: window.__ear.notes, loudest: window.__ear.loudest }));
    assert.deepEqual(ringing.notes.slice(0, 6), [12, 16, 19, 12, 16, 19]);
    assert.ok(ringing.loudest > 0.5 && ringing.loudest <= 1, `peak ${ringing.loudest} at full volume`);
    assert.equal(await state(page), 'done');
    await tm(page, 'stop-alarm').click();
    await quiet();
    assert.deepEqual((await listen(1600)).notes, []); // and it stays quiet
    assert.equal(await count(page, '__loops'), 1);
    assert.deepEqual(site.errors, []);
  } finally {
    await site.close();
  }
});

// A stand-in for the Notification API, so the permission prompt can be answered.
function fakeNotifications(answer) {
  return `(() => {
    window.__asked = 0;
    window.__notes = [];
    window.__closed = 0;
    class FakeNotification {
      constructor(title, options) { window.__notes.push({ title, ...options }); }
      close() { window.__closed += 1; }
      static requestPermission() {
        window.__asked += 1;
        FakeNotification.permission = ${JSON.stringify(answer)};
        return Promise.resolve(FakeNotification.permission);
      }
    }
    FakeNotification.permission = sessionStorage.getItem('fake-permission') || 'default';
    window.Notification = FakeNotification;
  })()`;
}

test('notifications: permission is asked only when the box is ticked, and the alarm then notifies', async () => {
  const site = await setup({ clock: true, init: [fakeNotifications('granted')] });
  const { page } = site;
  try {
    // Opening the page, starting a timer, letting it finish: nobody is asked.
    assert.equal(await count(page, '__asked'), 0);
    assert.equal(await tm(page, 'notify').isChecked(), false);
    await setBoxes(page, { s: '2' });
    await tm(page, 'go').click();
    await page.clock.runFor(2100);
    assert.equal(await state(page), 'done');
    assert.equal(await count(page, '__asked'), 0);
    assert.deepEqual(await page.evaluate(() => window.__notes), []);
    await tm(page, 'stop-alarm').click();
    await tm(page, 'reset').click();

    await tm(page, 'notify').check();
    await page.waitForFunction(() => window.__asked === 1);
    await page.waitForFunction(() => JSON.parse(localStorage.getItem('benri:timer:settings')).notify === true);
    assert.equal(await tm(page, 'notify').isChecked(), true);

    await tm(page, 'go').click();
    await page.clock.runFor(2100);
    const notes = await page.evaluate(() => window.__notes);
    assert.equal(notes.length, 1);
    assert.equal(notes[0].title, 'Time is up');
    assert.equal(tidy(notes[0].body), 'Finished at 9:00 AM');
    assert.equal(notes[0].tag, 'benri-timer');
    assert.match(notes[0].icon, /\/assets\/icons\/icon-192\.png$/);
    // Stopping the alarm takes the notification away again.
    assert.equal(await count(page, '__closed'), 0);
    await tm(page, 'stop-alarm').click();
    assert.equal(await count(page, '__closed'), 1);
    assert.equal(await count(page, '__asked'), 1);

    // Unticking is remembered and asks nothing.
    await tm(page, 'notify').uncheck();
    assert.equal(await page.evaluate(() => JSON.parse(localStorage.getItem('benri:timer:settings')).notify), false);
    assert.equal(await count(page, '__asked'), 1);
    assert.deepEqual(site.errors, []);
  } finally {
    await site.close();
  }
});

test('notifications: a refusal is explained and the box stays off; no support means no box', async () => {
  const denied = await setup({ init: [fakeNotifications('denied')] });
  try {
    const { page } = denied;
    // click(), not check(): the tool unticks the box again, which is the point.
    await tm(page, 'notify').click();
    await page.waitForFunction(() => window.__asked === 1);
    await page.waitForFunction(() => !document.querySelector('[data-tm="notify"]').checked);
    const noteId = await tm(page, 'notify').getAttribute('aria-describedby');
    assert.equal(await clean(page.locator(`#${noteId}`)), 'Notifications are blocked for this site. Allow them in your browser settings, then tick this box again.');
    assert.equal(await page.evaluate(() => JSON.parse(localStorage.getItem('benri:timer:settings')).notify), false);
    // Already refused: ticking again explains, and does not nag the browser.
    await tm(page, 'notify').click();
    await page.waitForFunction(() => !document.querySelector('[data-tm="notify"]').checked);
    assert.equal(await count(page, '__asked'), 1);
    assert.equal(await page.locator(`#${noteId}`).isVisible(), true);
    // The timer itself is unaffected.
    await setBoxes(page, { s: '1' });
    await tm(page, 'go').click();
    await page.waitForFunction(() => document.querySelector('[data-tm="timer"]').dataset.state === 'done');
    assert.deepEqual(await page.evaluate(() => window.__notes), []);
    assert.deepEqual(denied.errors, []);
  } finally {
    await denied.close();
  }

  // The real thing in this browser: permission is already "denied" (headless).
  const real = await setup();
  try {
    const { page } = real;
    assert.equal(await page.evaluate(() => Notification.permission), 'denied');
    await tm(page, 'notify').click();
    await page.waitForFunction(() => !document.querySelector('[data-tm="notify"]').checked);
    assert.match(await clean(tm(page, 'alarm')), /Notifications are blocked for this site\./);
    assert.deepEqual(real.errors, []);
  } finally {
    await real.close();
  }

  const none = await setup({
    init: [
      () => {
        delete window.Notification;
        Object.defineProperty(navigator, 'wakeLock', { value: undefined, configurable: true });
        delete Navigator.prototype.wakeLock;
        delete window.AudioContext;
        delete window.webkitAudioContext;
      },
    ],
  });
  try {
    const { page } = none;
    assert.equal(await page.evaluate(() => typeof Notification), 'undefined');
    assert.equal(await tm(page, 'notify').count(), 0);
    assert.equal(await tm(page, 'wake').count(), 0);
    assert.equal(await tm(page, 'vibrate').count(), 0); // no touch screen here
    // No notifications, no wake lock, no Web Audio: the timer still works and says so on screen.
    await setBoxes(page, { s: '1' });
    await tm(page, 'go').click();
    await page.waitForFunction(() => document.querySelector('[data-tm="timer"]').dataset.state === 'done');
    assert.equal(await tm(page, 'stop-alarm').isVisible(), true);
    await tm(page, 'test-sound').click();
    await tm(page, 'stop-alarm').click();
    assert.equal(await tm(page, 'stop-alarm').isVisible(), false);
    assert.deepEqual(none.errors, []);
  } finally {
    await none.close();
  }
});

test('screen wake lock: held while the timer page shows a running timer, released otherwise', async () => {
  const site = await setup({
    clock: true,
    init: [
      () => {
        window.__wake = { asked: 0, released: 0, held: 0 };
        const request = async () => {
          window.__wake.asked += 1;
          window.__wake.held += 1;
          const lock = new EventTarget();
          lock.released = false;
          lock.release = async () => {
            if (lock.released) return;
            lock.released = true;
            window.__wake.released += 1;
            window.__wake.held -= 1;
            lock.dispatchEvent(new Event('release'));
          };
          return lock;
        };
        Object.defineProperty(navigator, 'wakeLock', { value: { request }, configurable: true });
      },
    ],
  });
  const { page } = site;
  const wake = () => page.evaluate(() => window.__wake);
  try {
    assert.equal(await tm(page, 'wake').isChecked(), true);
    assert.deepEqual(await wake(), { asked: 0, released: 0, held: 0 }); // not for an idle timer
    await tm(page, 'preset').first().click();
    await page.waitForFunction(() => window.__wake.held === 1);
    await page.clock.runFor(1000);
    assert.equal((await wake()).asked, 1); // asked once, not on every tick

    // Leaving the page lets go (that is the mount's cleanup)…
    await hop(page, 'text-counter', '#tool-text-counter textarea');
    await page.waitForFunction(() => window.__wake.held === 0);
    // …and coming back takes it again.
    await hop(page, 'timer', '[data-tm="display"]');
    await page.waitForFunction(() => window.__wake.held === 1);

    // A hidden tab loses the lock; it is asked for again when the tab returns.
    await page.evaluate(() => {
      Object.defineProperty(document, 'visibilityState', { value: 'hidden', configurable: true });
      document.dispatchEvent(new Event('visibilitychange'));
    });
    await page.waitForFunction(() => window.__wake.held === 0);
    await page.evaluate(() => {
      delete document.visibilityState;
      document.dispatchEvent(new Event('visibilitychange'));
    });
    await page.waitForFunction(() => window.__wake.held === 1);

    await tm(page, 'wake').uncheck();
    await page.waitForFunction(() => window.__wake.held === 0);
    await tm(page, 'wake').check();
    await page.waitForFunction(() => window.__wake.held === 1);
    await tm(page, 'go').click(); // pause
    await page.waitForFunction(() => window.__wake.held === 0);
    const final = await wake();
    assert.equal(final.asked, final.released);
    assert.deepEqual(site.errors, []);
  } finally {
    await site.close();
  }
});

test('time is up: a slow pulse, and none at all for people who asked for less motion', async () => {
  for (const reducedMotion of ['no-preference', 'reduce']) {
    const site = await setup({ contextOptions: { reducedMotion } });
    const { page } = site;
    try {
      await setBoxes(page, { s: '1' });
      await tm(page, 'go').click();
      await page.waitForFunction(() => document.querySelector('[data-tm="timer"]').dataset.ringing === 'true');
      const style = await tm(page, 'timer').evaluate((el) => {
        const cs = getComputedStyle(el);
        return { name: cs.animationName, seconds: parseFloat(cs.animationDuration), shadow: cs.boxShadow };
      });
      if (reducedMotion === 'reduce') {
        assert.equal(style.name, 'none');
      } else {
        assert.equal(style.name, 'tm-ring');
        assert.ok(style.seconds >= 1, `one pulse takes ${style.seconds}s`); // far below three flashes a second
      }
      assert.notEqual(style.shadow, 'none'); // the frame is there either way
      // Said in words and with an icon, not by colour alone.
      assert.equal(await clean(page.locator('#tool-timer .tm-status').first()), 'Time is up');
      assert.equal(await page.locator('#tool-timer .tm-status__icon svg').first().isVisible(), true);
      assert.deepEqual(site.errors, []);
    } finally {
      await site.close();
    }
  }
});

test('two tabs share one timer: what happens in one shows up in the other', async () => {
  const site = await setup();
  const { page } = site;
  try {
    const other = await site.context.newPage();
    const otherErrors = [];
    other.on('pageerror', (err) => otherErrors.push(err.message));
    await other.goto(`${site.url}?lang=en#/timer`);
    await other.waitForSelector('[data-tm="display"]');
    const stateOf = (p, wanted) => p.waitForFunction((s) => document.querySelector('[data-tm="timer"]').dataset.state === s, wanted);

    await page.locator('[data-tm="preset"][data-minutes="15"]').click();
    await stateOf(other, 'running');
    assert.match(await tm(other, 'display').innerText(), /^(15:00|14:5\d)$/);

    await tm(other, 'go').click(); // pause in the second tab
    await stateOf(page, 'paused');
    assert.equal(await tm(page, 'display').innerText(), await tm(other, 'display').innerText());

    await tm(page, 'reset').click();
    await stateOf(other, 'idle');
    assert.equal(await tm(other, 'display').innerText(), '15:00');
    assert.deepEqual(await other.evaluate(() => [...document.querySelectorAll('[data-tm^="box-"]')].map((box) => box.value)), ['0', '15', '0']);

    // The alarm rings in both; stopping it in one stops it in the other.
    await setBoxes(page, { s: '1' });
    await tm(page, 'go').click();
    await page.waitForFunction(() => document.querySelector('[data-tm="timer"]').dataset.ringing === 'true');
    await other.waitForFunction(() => document.querySelector('[data-tm="timer"]').dataset.ringing === 'true');
    await tm(other, 'stop-alarm').click();
    await page.waitForFunction(() => document.querySelector('[data-tm="timer"]').dataset.ringing === 'false');
    assert.equal(await state(page), 'done');
    assert.equal((await engine(page)).loop, false);
    assert.deepEqual(otherErrors, []);
    assert.deepEqual(site.errors, []);
  } finally {
    await site.close();
  }
});

test('the countdown, the laps and the settings survive a language switch', async () => {
  const site = await setup({ clock: true });
  const { page } = site;
  const switchTo = async (lang) => {
    await page.selectOption('#lang-select', lang);
    await page.waitForFunction((code) => document.documentElement.lang === code, lang);
    // Attached, not visible: in stopwatch mode the timer's read-out is hidden.
    await page.waitForSelector('#tool-timer [data-tm="display"]', { state: 'attached' });
  };
  try {
    await tm(page, 'sound').uncheck();
    await page.locator('[data-tm="preset"][data-minutes="25"]').click();
    await page.clock.runFor(5 * SECOND);
    await modeLabel(page, 1).click();
    await tm(page, 'watch-go').click();
    await page.clock.runFor(4560);
    await tm(page, 'lap').click();
    await page.clock.runFor(1230);

    await switchTo('ja');
    // Still on the stopwatch, still running, the lap is there.
    assert.equal(await tm(page, 'watch-view').isVisible(), true);
    assert.equal(await tm(page, 'watch-display').innerText(), '00:05.79');
    assert.equal(await tm(page, 'watch-go').innerText(), '停止');
    assert.deepEqual(await page.locator('.tm-laps thead th').allInnerTexts(), ['ラップ', 'ラップタイム', '合計']);
    assert.equal(await clean(page.locator('.tm-laps tbody tr')), '1 00:04.56 00:04.56');
    assert.equal(await clean(tm(page, 'current-lap')), 'ラップ 2 00:01.23');
    assert.equal(await page.title(), '24:50 · タイマーとストップウォッチ — Benri');

    await modeLabel(page, 0).click();
    assert.equal(await state(page), 'running');
    assert.equal(await tm(page, 'display').innerText(), '24:50');
    assert.equal(await clean(page.locator('#tool-timer .tm-status').first()), '残り時間');
    assert.equal(await clean(tm(page, 'meta')), '9:25 に終了');
    assert.equal(await tm(page, 'go').innerText(), '一時停止');
    assert.equal(await tm(page, 'sound').isChecked(), false);
    assert.equal((await engine(page)).views, 1);

    // German writes the hundredths after a comma.
    await switchTo('de');
    await modeLabel(page, 1).click();
    assert.equal(await tm(page, 'watch-display').innerText(), '00:05,79');
    assert.equal(await clean(page.locator('.tm-laps tbody tr')), '1 00:04,56 00:04,56');
    await page.clock.runFor(1000);
    assert.match(await tm(page, 'watch-display').innerText(), /^00:06,7[789]$/); // running: a frame behind at most
    assert.equal(await page.title(), '24:49 · Timer und Stoppuhr — Benri');
    assert.deepEqual(site.errors, []);
  } finally {
    await site.close();
  }
});

test('on another page: the tab title and the bar follow a language switch', async () => {
  const site = await setup({ clock: true });
  const { page } = site;
  const switchTo = async (lang) => {
    await page.selectOption('#lang-select', lang);
    await page.waitForFunction((code) => document.documentElement.lang === code, lang);
    await page.waitForSelector('#tool-text-counter textarea');
  };
  try {
    await setBoxes(page, { s: '3' });
    await tm(page, 'go').click();
    await hop(page, 'text-counter', '#tool-text-counter textarea');
    assert.equal(await page.title(), `00:03 · ${counterStrings.en.name} — Benri`);

    // The shell writes a new title in the new language; the countdown goes back in front of it at once.
    await switchTo('fr');
    assert.equal(await page.title(), `00:03 · ${counterStrings.fr.name} — Benri`);

    await page.clock.runFor(3100);
    const banner = page.locator('.tm-banner');
    assert.equal(await banner.count(), 1);
    assert.equal(await clean(banner.locator('.tm-banner__title')), strings.fr.timeUp);
    assert.deepEqual(await banner.locator('.btn').allInnerTexts(), [strings.fr.stopAlarm, strings.fr.openTimer]);

    // A minute later the alarm has gone quiet and nothing ticks any more, but
    // the bar is still there. It changes language with the rest of the page.
    await page.clock.runFor(61 * SECOND);
    const e = await engine(page);
    assert.deepEqual([e.ringing, e.interval, e.banner], [false, false, true]);
    assert.deepEqual(await banner.locator('.btn').allInnerTexts(), [core.fr.close, strings.fr.openTimer]);
    await switchTo('ja');
    assert.equal(await clean(banner.locator('.tm-banner__title')), strings.ja.timeUp);
    assert.equal(await clean(banner.locator('.note')), '9:00 に終了しました');
    assert.deepEqual(await banner.locator('.btn').allInnerTexts(), [core.ja.close, strings.ja.openTimer]);
    assert.equal(await page.title(), `${strings.ja.timeUp} · ${counterStrings.ja.name} — Benri`);

    await banner.locator('button').click();
    assert.equal(await page.locator('.tm-banner').count(), 0);
    assert.equal(await page.title(), `${counterStrings.ja.name} — Benri`);
    assert.deepEqual(site.errors, []);
  } finally {
    await site.close();
  }
});

// What the shell would do to carry a timer on after a reload on another tool's
// page: build the same ctx that mount() gets and hand it to resume().
const resumeFromShell = (page) =>
  page.evaluate(async () => {
    const [{ getTool }, { t, fmt, getLangInfo }, { makeStore, toast, copyText }, timer] = await Promise.all([
      import('./assets/js/registry.js'),
      import('./assets/js/i18n.js'),
      import('./assets/js/ui.js'),
      import('./tools/timer/tool.js'),
    ]);
    const info = getLangInfo();
    timer.resume({ t: getTool('timer').t, tc: t, lang: info.code, locale: info.locale, dir: info.dir, fmt, store: makeStore('timer'), toast, copy: copyText });
  });

test('resume(): a page reloaded on another tool can carry the stored timer on', async () => {
  const site = await setup();
  const { page } = site;
  const reload = async () => {
    await page.reload();
    await page.waitForSelector('#tool-text-counter textarea');
  };
  try {
    await setBoxes(page, { s: '6' });
    await tm(page, 'go').click();
    await hop(page, 'text-counter', '#tool-text-counter textarea');
    await reload();
    // The timer page is not open here, but the timer saved `wake: true`, so
    // the shell loads it and carries the countdown on by itself.
    assert.equal(await page.evaluate(() => localStorage.getItem('benri:timer:wake')), 'true');
    await page.waitForFunction(() => /^00:0\d · Text counter — Benri$/.test(document.title));

    // Asking again, as often as anyone likes, changes nothing.
    await resumeFromShell(page);
    await resumeFromShell(page);
    assert.match(await page.title(), /^00:0\d · Text counter — Benri$/);
    let e = await engine(page);
    assert.deepEqual([e.status, e.views, e.interval, e.deadline, e.unlocking], ['running', 0, true, true, true]);
    assert.equal(await count(page, '__intervals'), 1);

    const banner = page.locator('.tm-banner');
    await banner.waitFor({ timeout: 10000 });
    assert.match(await clean(banner), /^Time is up Finished at \d{1,2}:\d{2} [AP]M Stop alarm Open timer$/);
    // The bar is styled although the timer page was never opened here.
    assert.equal(await banner.evaluate((el) => getComputedStyle(el).position), 'fixed');
    e = await engine(page);
    assert.deepEqual([e.status, e.ringing, e.rings], ['done', true, 1]);
    assert.equal(await count(page, '__loops'), 1);
    await banner.locator('button').click();
    assert.equal(await page.locator('.tm-banner').count(), 0);
    assert.equal(await count(page, '__intervals'), 0);

    // A timer that ended while the page was closed: said, with no sound.
    await page.evaluate(() => {
      localStorage.setItem('benri:timer:timer', JSON.stringify({ status: 'running', set: 600000, total: 600000, endAt: Date.now() - 95000, remaining: 0, finishedAt: 0, seen: true }));
      localStorage.setItem('benri:timer:wake', 'true'); // as a running timer leaves it
    });
    await reload();
    await banner.waitFor();
    assert.match(await clean(banner), /^Time is up Finished at \d{1,2}:\d{2} [AP]M Close Open timer$/);
    e = await engine(page);
    assert.deepEqual([e.status, e.ringing, e.rings, e.interval], ['done', false, 0, false]);
    assert.equal(await count(page, '__loops'), 0);
    assert.equal(await page.title(), 'Time is up · Text counter — Benri');
    // Opening the timer from the bar shows the finished timer; having looked at it, the bar does not come back.
    await banner.locator('a').click();
    await page.waitForSelector('[data-tm="display"]');
    assert.equal(await state(page), 'done');
    await hop(page, 'text-counter', '#tool-text-counter textarea');
    assert.equal(await page.locator('.tm-banner').count(), 0);
    assert.equal(await page.title(), 'Text counter — Benri');
    assert.deepEqual(site.errors, []);
  } finally {
    await site.close();
  }
});

test('stopwatch: a time of many days, and hour-long laps, still fit a 320 px phone', async () => {
  const site = await setup({ lang: 'de', viewport: { width: 320, height: 700 } });
  const { page } = site;
  try {
    for (const [hours, shown] of [
      [11, '11:12:34,32'],
      [100, '100:12:34,32'],
      [1000, '1000:12:34,32'], // forgotten for six weeks
    ]) {
      await page.evaluate((accumulated) => {
        localStorage.setItem('benri:timer:mode', '"stopwatch"');
        localStorage.setItem(
          'benri:timer:stopwatch',
          JSON.stringify({ status: 'stopped', startedAt: 0, accumulated, laps: [3600000 + 1230, 3 * 3600000 + 45670, 10 * 3600000 + 59 * 60000 + 59990] }),
        );
      }, hours * HOUR + 754320);
      await page.reload();
      await page.waitForSelector('[data-tm="watch-display"]');
      assert.equal(await tm(page, 'watch-display').innerText(), shown);
      const spare = await tm(page, 'watch-display').evaluate((el) => {
        const panel = el.closest('.panel').getBoundingClientRect();
        const box = el.getBoundingClientRect();
        return Math.min(box.left - panel.left, panel.right - box.right, el.clientWidth - el.scrollWidth + 1);
      });
      assert.ok(spare > 0, `${shown} spills out of its panel (${spare})`);
      assert.ok((await sideways(page)) <= 0, `${shown} scrolls sideways`);
      // Three hour-long laps, two of them with a mark ("Schnellste") to fit in as well.
      assert.deepEqual(
        await page.locator('.tm-laps tbody tr').evaluateAll((trs) => trs.map((tr) => [...tr.children].map((cell) => cell.innerText.replace(/\s+/g, ' ').trim()))),
        [
          ['3', 'Langsamste 07:59:14,32', '10:59:59,99'],
          ['2', '02:00:44,44', '03:00:45,67'],
          ['1', 'Schnellste 01:00:01,23', '01:00:01,23'],
        ],
      );
      assert.ok(await page.locator('#tool-timer .table-wrap').evaluate((el) => el.scrollWidth <= el.clientWidth), `${shown}: lap table scrolls sideways`);
    }
    assert.deepEqual(site.errors, []);
  } finally {
    await site.close();
  }
});

test('mounts in all ten languages at 320 px with no errors, no missing strings and no sideways scroll', async () => {
  const site = await setup({ viewport: { width: 320, height: 700 } });
  const { page } = site;
  const names = new Set();
  const ups = new Set();
  try {
    for (const lang of LANG_CODES) {
      await page.evaluate(() => localStorage.clear());
      await site.goto('timer', { lang });
      const locale = await page.evaluate(() => document.documentElement.lang);
      const where = (what) => `${lang}: ${what}`;
      const text = () => clean(page.locator('#tool-timer'));
      const noJunk = async (what) => {
        const body = await text();
        assert.doesNotMatch(body, /NaN|undefined|\bnull\b|Invalid Date/, where(what));
        // No string fell back to its key.
        assert.doesNotMatch(body, /\b(modeTimer|timeLeft|timeUp|endsAt|finishedAt|quickStart|addMinute|stopAlarm|alarmTitle|keepOpenHint|lapsTitle|lapTime|noLaps|copyLaps|lapN)\b/, where(what));
      };

      assert.equal(await tm(page, 'display').innerText(), '05:00', where('default duration'));
      assert.equal(await page.title(), `${strings[lang].name} — Benri`);
      names.add(strings[lang].name);
      // The read-out is left-to-right everywhere, Arabic included.
      assert.equal(await tm(page, 'display').evaluate((el) => getComputedStyle(el).direction), 'ltr', lang);
      // Presets are labelled by Intl in the language itself.
      const expected = await page.evaluate(
        ([minutes, tag]) => minutes.map((n) => new Intl.NumberFormat(tag === 'ar' ? 'ar-u-nu-latn' : tag === 'hi' ? 'hi-u-nu-latn' : tag, { style: 'unit', unit: 'minute' }).format(n)),
        [PRESET_MINUTES, locale],
      );
      assert.deepEqual(await tm(page, 'preset').allInnerTexts(), expected, lang);
      assert.match(expected[7], /60/, lang); // Latin digits, in Arabic and Hindi too
      assert.ok((await sideways(page)) <= 0, where('idle timer scrolls sideways'));
      await noJunk('idle');

      // A one-hour timer: the widest countdown there is at this size.
      await page.locator('[data-tm="preset"][data-minutes="60"]').click();
      assert.match(await tm(page, 'display').innerText(), /^(01:00:00|00:59:5\d)$/, lang);
      assert.match(await page.title(), /^(01:00:00|59:5\d) · /, lang);
      assert.match(await clean(tm(page, 'meta')), /\d{1,2}:\d{2}/, lang);
      assert.ok((await sideways(page)) <= 0, where('running timer scrolls sideways'));
      const fits = await tm(page, 'display').evaluate((el) => el.getBoundingClientRect().right <= el.closest('.panel').getBoundingClientRect().right && el.getBoundingClientRect().left >= el.closest('.panel').getBoundingClientRect().left);
      assert.ok(fits, where('the read-out spills out of its panel'));
      await noJunk('running');
      await tm(page, 'go').click();
      assert.equal(await clean(page.locator('#tool-timer .tm-status').first()), strings[lang].paused, lang);
      await tm(page, 'reset').click();

      // Time is up.
      await setBoxes(page, { s: '1' });
      await tm(page, 'go').click();
      await page.waitForFunction(() => document.querySelector('[data-tm="timer"]').dataset.state === 'done');
      assert.equal(await clean(page.locator('#tool-timer .tm-status').first()), strings[lang].timeUp, lang);
      assert.equal(await tm(page, 'stop-alarm').innerText(), strings[lang].stopAlarm, lang);
      ups.add(strings[lang].timeUp);
      assert.ok((await sideways(page)) <= 0, where('finished timer scrolls sideways'));
      await noJunk('done');
      await tm(page, 'stop-alarm').click();
      await tm(page, 'reset').click();

      // Stopwatch with laps.
      await modeLabel(page, 1).click();
      await tm(page, 'watch-go').click();
      for (let i = 0; i < 3; i += 1) {
        await page.waitForTimeout(40 + i * 45);
        await tm(page, 'lap').click();
      }
      await tm(page, 'watch-go').click();
      const decimal = await page.evaluate((tag) => new Intl.NumberFormat(tag).formatToParts(1.5).find((p) => p.type === 'decimal').value, locale === 'ar' ? 'ar-u-nu-latn' : locale === 'hi' ? 'hi-u-nu-latn' : locale);
      assert.match(await tm(page, 'watch-display').innerText(), new RegExp(`^00:00\\${decimal}\\d\\d$`), lang);
      assert.equal(await page.locator('.tm-laps tbody tr').count(), 3, lang);
      assert.equal(await page.locator('.tm-laps .tm-tag--fastest').innerText(), strings[lang].fastest, lang);
      assert.equal(await page.locator('.tm-laps .tm-tag--slowest').innerText(), strings[lang].slowest, lang);
      assert.equal(await page.locator('.tm-laps td .ltr').first().evaluate((el) => getComputedStyle(el).direction), 'ltr', lang);
      assert.ok((await sideways(page)) <= 0, where('stopwatch scrolls sideways'));
      // The lap table itself fits too; nothing has to be scrolled inside it.
      const wrap = page.locator('#tool-timer .table-wrap');
      assert.ok(await wrap.evaluate((el) => el.scrollWidth <= el.clientWidth), where('lap table scrolls sideways'));
      await noJunk('stopwatch');
      // Every button is big enough for a thumb.
      const small = await page.locator('#tool-timer button:visible, #tool-timer .check:visible').evaluateAll((els) => els.filter((el) => el.getBoundingClientRect().height < 44).map((el) => el.textContent));
      assert.deepEqual(small, [], where('touch targets under 44 px'));
    }
    assert.equal(names.size, 10);
    assert.equal(ups.size, 10);
    assert.deepEqual(site.errors, []);
  } finally {
    await site.close();
  }
});

test('Arabic: right-to-left layout, the alarm bar on another page, clock times in one piece', async () => {
  const site = await setup({ lang: 'ar', viewport: { width: 360, height: 740 } });
  const { page } = site;
  try {
    assert.equal(await page.evaluate(() => document.documentElement.dir), 'rtl');
    // The read-out hugs the right-hand edge, where Arabic lines start.
    const edges = await tm(page, 'display').evaluate((el) => {
      const panel = el.closest('.panel').getBoundingClientRect();
      const box = el.getBoundingClientRect();
      return { left: box.left - panel.left, right: panel.right - box.right };
    });
    assert.ok(edges.right < edges.left, JSON.stringify(edges));

    await setBoxes(page, { s: '2' });
    await tm(page, 'go').click();
    assert.match(await clean(tm(page, 'meta')), /^ينتهي في \d{1,2}:\d{2} [صم]$/);
    // The time is wrapped in isolates, so the digits cannot be reordered by the Arabic around them.
    assert.match(await tm(page, 'meta').innerText(), /\u2068\d{1,2}:\d{2}\s[صم]\u2069/);
    await hop(page, 'unit-converter', '#tool-unit-converter > *');
    const banner = page.locator('.tm-banner');
    await banner.waitFor({ timeout: 10000 });
    assert.match(await clean(banner), /^انتهى الوقت انتهى في \d{1,2}:\d{2} [صم] إيقاف التنبيه فتح المؤقّت$/);
    assert.ok((await sideways(page)) <= 0);
    const box = await banner.boundingBox();
    assert.ok(box.x >= 0 && box.x + box.width <= 360, JSON.stringify(box));
    // "Open timer" leads to the finished timer; the alarm is still ringing there.
    await banner.locator('a').click();
    await page.waitForSelector('[data-tm="stop-alarm"]');
    assert.equal(await page.locator('.tm-banner').count(), 0);
    assert.equal(await tm(page, 'stop-alarm').isVisible(), true);
    assert.equal((await engine(page)).ringing, true);
    assert.equal(await count(page, '__loops'), 1);
    await tm(page, 'stop-alarm').click();
    assert.deepEqual(site.errors, []);
  } finally {
    await site.close();
  }
});

// Timer and stopwatch.
//
// Everything is derived from timestamps: a running timer is "ends at 14:32:10",
// a running stopwatch is "started at …, plus what was already on the clock".
// Nothing counts ticks, so a throttled background tab, a sleeping laptop or a
// page reload cannot make either of them drift.
//
// The state machines at the top are pure functions that take "now" as an
// argument (the tests drive them directly). Below them is one engine per page:
// this module stays loaded when the person opens another Benri tool, so the
// engine keeps the countdown, the tab title and the alarm going there, and the
// timer page simply re-attaches to it when it is opened again. (After a reload
// on another tool's page the module is not loaded at all; resume() is there
// for the shell to call in that case.)

import { h, clear, field, segmented, numberInput, readNumber, icon, nextId } from '../../assets/js/ui.js';

// ------------------------------------------------------------ constants ----

export const MAX_TIMER_MS = (99 * 3600 + 59 * 60 + 59) * 1000; // 99:59:59
export const DEFAULT_TIMER_MS = 5 * 60 * 1000;
export const PRESET_MINUTES = [1, 3, 5, 10, 15, 25, 30, 60];
/** The alarm rings for this long after the end time, then goes quiet by itself. */
export const RING_MS = 60 * 1000;
export const MAX_LAPS = 999;
/** The stopwatch counts no further than 9999:59:59.99 (about 416 days). */
export const MAX_STOPWATCH_MS = 10000 * 3600 * 1000 - 10;

const TICK_MS = 200;
const SAID_FOR_MS = 8000;
const VIBRATE_PATTERN = [300, 150, 300, 150, 300];
const VIBRATE_EVERY_MS = 2100;
const NOTIFY_TAG = 'benri-timer';
const ICON_URL = new URL('../../assets/icons/icon-192.png', import.meta.url).href;

const BELL_ICON = ['M6 16.500V10a6 6 0 0 1 12 0v6.500l1.500 1.500h-15z', 'M10 20.500a2 2 0 0 0 4 0', 'M12 2.500V4'];
const COPY_ICON = ['M9 9h10a1 1 0 0 1 1 1v10a1 1 0 0 1-1 1H9a1 1 0 0 1-1-1V10a1 1 0 0 1 1-1z', 'M16 5V4a1 1 0 0 0-1-1H5a1 1 0 0 0-1 1v10a1 1 0 0 0 1 1h1'];

// ------------------------------------------------------------ durations ----

/** A duration in whole seconds, between zero and 99:59:59, as milliseconds. */
export function clampDuration(ms) {
  if (!Number.isFinite(ms) || ms <= 0) return 0;
  return Math.min(Math.round(ms / 1000) * 1000, MAX_TIMER_MS);
}

/**
 * Milliseconds for typed hours, minutes and seconds. Parts may be larger than
 * 59 ("90" minutes) or fractional ("1.5" minutes): they simply add up. NaN when
 * a part is not a number or is negative.
 */
export function partsToMs({ h: hours = 0, m: minutes = 0, s: seconds = 0 } = {}) {
  const parts = [hours, minutes, seconds];
  if (parts.some((n) => typeof n !== 'number' || !Number.isFinite(n) || n < 0)) return NaN;
  return clampDuration((hours * 3600 + minutes * 60 + seconds) * 1000);
}

/** Hours, minutes and seconds of a duration, rounded up to the next whole second. */
export function msToParts(ms) {
  const total = Math.max(0, Math.ceil((Number.isFinite(ms) ? ms : 0) / 1000));
  return { h: Math.floor(total / 3600), m: Math.floor((total % 3600) / 60), s: total % 60 };
}

const pad2 = (n) => String(n).padStart(2, '0');

/**
 * Countdown text, MM:SS or HH:MM:SS. Seconds are rounded up, so a five-minute
 * timer starts on 05:00 and 00:00 only appears when the time really is up.
 */
export function formatCountdown(ms, { hours = false, pad = pad2 } = {}) {
  const p = msToParts(ms);
  return p.h > 0 || hours ? `${pad(p.h)}:${pad(p.m)}:${pad(p.s)}` : `${pad(p.m)}:${pad(p.s)}`;
}

/**
 * Stopwatch text, MM:SS.cc with hours in front once they are needed.
 * Hundredths are rounded down: a stopwatch never shows time that has not passed.
 */
export function formatStopwatch(ms, { decimal = '.', pad = pad2 } = {}) {
  const cs = Math.max(0, Math.floor((Number.isFinite(ms) ? ms : 0) / 10));
  const hours = Math.floor(cs / 360000);
  const body = `${pad(Math.floor(cs / 6000) % 60)}:${pad(Math.floor(cs / 100) % 60)}${decimal}${pad(cs % 100)}`;
  return hours > 0 ? `${pad(hours)}:${body}` : body;
}

/** The two formatters above with the locale's digits and decimal mark. */
export function localeClock(locale = 'en') {
  const two = new Intl.NumberFormat(locale, { minimumIntegerDigits: 2, maximumFractionDigits: 0, useGrouping: false });
  const decimal = new Intl.NumberFormat(locale).formatToParts(1.5).find((part) => part.type === 'decimal')?.value || '.';
  const pad = (n) => two.format(n);
  return {
    decimal,
    countdown: (ms, hours = false) => formatCountdown(ms, { hours, pad }),
    stopwatch: (ms) => formatStopwatch(ms, { decimal, pad }),
  };
}

// ---------------------------------------------------------------- timer ----
//
// status   meaning                        fields that matter
// idle     nothing is counting            set
// running  counting down                  endAt (a clock time), total
// paused   stopped part-way               remaining, total
// done     the end time has passed        finishedAt, seen
//
// `set` is what the person asked for (Restart uses it again); `total` also
// includes minutes added on the way and is what the progress bar measures.
// `seen` turns true once the person has stopped the alarm or looked at the
// finished timer.

export function createTimer(set = DEFAULT_TIMER_MS) {
  return { status: 'idle', set: clampDuration(set), total: 0, endAt: 0, remaining: 0, finishedAt: 0, seen: true };
}

/** Change the duration that Start will use. Only while nothing is counting. */
export function timerSet(state, ms) {
  const set = clampDuration(ms);
  return state.status !== 'idle' || state.set === set ? state : { ...state, set };
}

export function timerStart(state, ms, now) {
  const set = clampDuration(ms);
  if (!set) return state;
  return { status: 'running', set, total: set, endAt: now + set, remaining: 0, finishedAt: 0, seen: true };
}

/** Let time pass: a running timer whose end time has come is done. */
export function timerAdvance(state, now) {
  if (state.status !== 'running' || now < state.endAt) return state;
  return { ...state, status: 'done', finishedAt: state.endAt, endAt: 0, remaining: 0, seen: false };
}

export function timerPause(state, now) {
  const current = timerAdvance(state, now);
  if (current.status !== 'running') return current;
  return { ...current, status: 'paused', remaining: current.endAt - now, endAt: 0 };
}

export function timerResume(state, now) {
  if (state.status !== 'paused') return state;
  return { ...state, status: 'running', endAt: now + state.remaining, remaining: 0 };
}

/** Add time to a running or paused timer, never past 99:59:59 left. */
export function timerAdd(state, ms, now) {
  const current = timerAdvance(state, now);
  if (!(ms > 0)) return current;
  if (current.status === 'running') {
    const left = current.endAt - now;
    const next = Math.min(left + ms, MAX_TIMER_MS);
    return next === left ? current : { ...current, endAt: now + next, total: current.total + (next - left) };
  }
  if (current.status === 'paused') {
    const next = Math.min(current.remaining + ms, MAX_TIMER_MS);
    return next === current.remaining ? current : { ...current, remaining: next, total: current.total + (next - current.remaining) };
  }
  return current;
}

export function timerReset(state) {
  return state.status === 'idle' ? state : createTimer(state.set);
}

/** Run the same duration again. */
export function timerRestart(state, now) {
  return timerStart(state, state.set, now);
}

export function timerSeen(state) {
  return state.status === 'done' && !state.seen ? { ...state, seen: true } : state;
}

/** Milliseconds left (for an idle timer: the duration it is set to). */
export function timerRemaining(state, now) {
  if (state.status === 'running') return Math.max(0, state.endAt - now);
  if (state.status === 'paused') return state.remaining;
  if (state.status === 'idle') return state.set;
  return 0;
}

/** How much of the timer has passed, from 0 to 1. */
export function timerProgress(state, now) {
  if (state.status === 'done') return 1;
  if (state.status === 'idle' || !(state.total > 0)) return 0;
  return Math.min(1, Math.max(0, (state.total - timerRemaining(state, now)) / state.total));
}

const count = (value) => (typeof value === 'number' && Number.isFinite(value) && value >= 0 ? value : null);

/**
 * A timer read back from storage. Anything unreadable becomes an idle timer; a
 * running timer whose end time passed while the page was closed comes back as
 * done, at the time it really ended.
 */
export function reviveTimer(raw, now) {
  if (!raw || typeof raw !== 'object') return createTimer();
  const set = clampDuration(count(raw.set) ?? DEFAULT_TIMER_MS);
  const total = count(raw.total);
  const endAt = count(raw.endAt);
  const remaining = count(raw.remaining);
  const finishedAt = count(raw.finishedAt);
  const base = { set, total, endAt: 0, remaining: 0, finishedAt: 0, seen: true };
  if (total > 0 && total <= MAX_TIMER_MS * 2) {
    if (raw.status === 'running' && endAt !== null && endAt - now <= MAX_TIMER_MS) {
      return timerAdvance({ status: 'running', ...base, endAt }, now);
    }
    if (raw.status === 'paused' && remaining > 0 && remaining <= MAX_TIMER_MS) {
      return { status: 'paused', ...base, remaining };
    }
    if (raw.status === 'done' && finishedAt !== null) {
      // Nothing has finished in the future: the device clock was moved back,
      // or the number is not one this tool wrote (it may not even be a date).
      return { status: 'done', ...base, finishedAt: Math.min(finishedAt, now), seen: raw.seen !== false };
    }
  }
  return createTimer(set);
}

// ------------------------------------------------------------ stopwatch ----
//
// `accumulated` is the time on the clock from earlier runs; while running, the
// time since `startedAt` is added to it. `laps` holds the total time at each
// lap press, in whole hundredths so the lap times add up to exactly what the
// table shows.

export function createStopwatch() {
  return { status: 'idle', startedAt: 0, accumulated: 0, laps: [] };
}

export function swElapsed(state, now) {
  const elapsed = state.accumulated + (state.status === 'running' ? Math.max(0, now - state.startedAt) : 0);
  return Math.min(elapsed, MAX_STOPWATCH_MS);
}

/** Start, or carry on after a stop. */
export function swStart(state, now) {
  return state.status === 'running' ? state : { ...state, status: 'running', startedAt: now };
}

export function swStop(state, now) {
  return state.status !== 'running' ? state : { ...state, status: 'stopped', accumulated: swElapsed(state, now), startedAt: 0 };
}

export function swLap(state, now) {
  if (state.status !== 'running' || state.laps.length >= MAX_LAPS) return state;
  return { ...state, laps: [...state.laps, Math.floor(swElapsed(state, now) / 10) * 10] };
}

export function swReset() {
  return createStopwatch();
}

export function reviveStopwatch(raw, now) {
  if (!raw || typeof raw !== 'object' || !['running', 'stopped'].includes(raw.status)) return createStopwatch();
  const accumulated = count(raw.accumulated);
  const startedAt = count(raw.startedAt);
  if (accumulated === null || accumulated > MAX_STOPWATCH_MS || (raw.status === 'running' && startedAt === null)) return createStopwatch();
  const state = {
    status: raw.status,
    // A start time in the future means the device clock was moved back.
    startedAt: raw.status === 'running' ? Math.min(startedAt, now) : 0,
    accumulated,
    laps: [],
  };
  const elapsed = swElapsed(state, now);
  let previous = 0;
  for (const value of Array.isArray(raw.laps) ? raw.laps.slice(0, MAX_LAPS) : []) {
    if (count(value) === null) break;
    const lap = Math.floor(value / 10) * 10; // whole hundredths, as swLap() stores them
    if (lap < previous || lap > elapsed) break;
    state.laps.push(lap);
    previous = lap;
  }
  return state;
}

/**
 * Rows for the lap table, newest first: lap number, lap time, total time and
 * whether it is the fastest or slowest lap (only once there is something to
 * compare, and the earliest lap wins a tie).
 */
export function lapRows(laps) {
  const rows = laps.map((total, i) => ({ n: i + 1, lap: total - (i ? laps[i - 1] : 0), total, mark: null }));
  if (rows.length >= 2) {
    let fastest = rows[0];
    let slowest = rows[0];
    for (const row of rows) {
      if (row.lap < fastest.lap) fastest = row;
      if (row.lap > slowest.lap) slowest = row;
    }
    if (fastest.lap !== slowest.lap) {
      fastest.mark = 'fastest';
      slowest.mark = 'slowest';
    }
  }
  return rows.reverse();
}

/** Laps as tab-separated text, oldest first, ready to paste into a spreadsheet. */
export function lapsToText(laps, headers, format = formatStopwatch) {
  const lines = [headers.join('\t')];
  laps.forEach((total, i) => {
    lines.push([i + 1, format(total - (i ? laps[i - 1] : 0)), format(total)].join('\t'));
  });
  return lines.join('\n');
}

// ---------------------------------------------------------------- alarm ----

/** One round of the alarm: three soft rising beeps (an A major chord), then a rest. */
export const ALARM_NOTES = [
  { at: 0, length: 0.15, hz: 880 },
  { at: 0.18, length: 0.15, hz: 1108.73 },
  { at: 0.36, length: 0.42, hz: 1318.51 },
];
export const ALARM_CYCLE_SECONDS = 1.4;

/**
 * The alarm round as audio samples (-1 … 1), generated rather than loaded from
 * a file. Each beep fades in and out so there are no clicks, and the round
 * starts and ends in silence so it can loop seamlessly.
 */
export function alarmSamples(sampleRate) {
  const out = new Float32Array(Math.round(sampleRate * ALARM_CYCLE_SECONDS));
  for (const note of ALARM_NOTES) {
    const start = Math.round(note.at * sampleRate);
    const length = Math.round(note.length * sampleRate);
    for (let i = 0; i < length && start + i < out.length; i += 1) {
      const t = i / sampleRate;
      const fadeIn = Math.min(1, t / 0.008);
      const fadeOut = Math.min(1, (note.length - t) / 0.04);
      const envelope = fadeIn * fadeOut * Math.exp(-t * 3);
      const phase = 2 * Math.PI * note.hz * t;
      out[start + i] += 0.7 * envelope * (Math.sin(phase) + 0.25 * Math.sin(2 * phase));
    }
  }
  return out;
}

/** Slider position (0–100) to loudness; squared, because ears are not linear. */
export function volumeToGain(volume) {
  const v = Math.min(100, Math.max(0, Number.isFinite(volume) ? volume : 0)) / 100;
  return v * v;
}

const DEFAULT_SETTINGS = { sound: true, volume: 70, vibrate: true, notify: false, wake: true };

export function reviveSettings(raw) {
  const out = { ...DEFAULT_SETTINGS };
  if (!raw || typeof raw !== 'object') return out;
  for (const key of ['sound', 'vibrate', 'notify', 'wake']) if (typeof raw[key] === 'boolean') out[key] = raw[key];
  if (count(raw.volume) !== null) out.volume = Math.min(100, Math.max(10, Math.round(raw.volume / 10) * 10));
  return out;
}

// --------------------------------------------------------------- engine ----

function setText(el, text) {
  if (el.textContent !== text) el.textContent = text;
}

function setData(el, key, value) {
  if (el.dataset[key] !== value) el.dataset[key] = value;
}

/** How much room a read-out needs: 05:00, 00:05:00, 01:00:00.00 or (days later) 100:00:00.00. */
const sizeOf = (text) => (text.length > 11 ? 'huge' : text.length > 8 ? 'long' : text.length > 5 ? 'normal' : 'short');

/** Whole days between two moments on the calendar (0 when both are on the same day). */
export function calendarDaysApart(at, now) {
  const midnight = (ms) => {
    const d = new Date(ms);
    return Date.UTC(d.getFullYear(), d.getMonth(), d.getDate());
  };
  return Math.round(Math.abs(midnight(at) - midnight(now)) / 86400000);
}

/**
 * "Ends at 2:32 PM" / "Finished at 2:32 PM". On another day the weekday is
 * given ("Ends Wed 1:05 AM"), and beyond a week the date, so that a timer
 * found again weeks later does not seem to have ended this morning. Those
 * two use the strings without "at": a preposition that suits a clock time is
 * wrong before a day in most languages.
 */
export function whenText(t, fmt, kind, at, now) {
  const days = calendarDaysApart(at, now);
  const options = { hour: 'numeric', minute: '2-digit' };
  if (days > 6) Object.assign(options, { year: 'numeric', month: 'short', day: 'numeric' });
  else if (days > 0) options.weekday = 'short';
  // Isolated, so "2:32 PM" stays in one piece inside a right-to-left sentence.
  const time = `\u2068${fmt.date(new Date(at), options)}\u2069`;
  return t(`${kind}${days > 0 ? 'On' : 'At'}`, { time });
}

function vibrationSupported() {
  return typeof navigator.vibrate === 'function' && navigator.maxTouchPoints > 0;
}

function wakeLockSupported() {
  return Boolean(navigator.wakeLock && typeof navigator.wakeLock.request === 'function');
}

let engine = null;

function createEngine(ctx) {
  let { t, tc, fmt, store } = ctx;
  let clock = localeClock(ctx.locale);

  let timer = reviveTimer(store.get('timer'), Date.now());
  let watch = reviveStopwatch(store.get('stopwatch'), Date.now());
  let settings = reviveSettings(store.get('settings'));

  const views = new Set(); // the mounted timer page, when there is one
  let showRequested = false; // "Open timer" was pressed on another page
  let ringing = false;
  let ringUntil = 0;
  let rings = 0;
  let vibrateAt = 0;
  let vibrated = false;
  let interval = 0;
  let deadline = 0;
  let titleBase = '';
  let titleShown = null;
  let banner = null;
  let sentinel = null;
  let wakePending = false;
  let wakeBlocked = false;
  let notification = null;
  let unlocking = false;
  let pendingEvents = [];

  const visible = () => document.visibilityState === 'visible';
  /** Is the countdown itself on screen (the timer page, and not on its stopwatch side)? */
  const timerShown = () => {
    for (const view of views) if (view.showsTimer()) return true;
    return false;
  };
  // What this tab last found (or put) in storage, as text. Anything else found
  // there later was written by another tab, and is then newer than what this
  // tab holds. Comparing with what was really stored, rather than with what
  // this tab meant to store, keeps a tab whose writes fail (storage full or
  // blocked) from mistaking its own old leftovers for news.
  const seenIn = {};
  const note = (key) => {
    seenIn[key] = JSON.stringify(store.get(key));
  };
  for (const key of ['timer', 'stopwatch', 'settings']) note(key);
  const saveTimer = () => {
    store.set('timer', timer);
    // Asks the shell to load this tool on any page while there is a countdown
    // to carry on with, or an alarm nobody has seen yet (see resume() below).
    store.set('wake', timer.status === 'running' || (timer.status === 'done' && !timer.seen));
    note('timer');
  };
  const saveWatch = () => {
    store.set('stopwatch', watch);
    note('stopwatch');
  };
  /** Calls `apply` with what another tab has saved under `key` since this tab last looked. */
  const takeNews = (key, apply) => {
    const raw = store.get(key);
    const text = JSON.stringify(raw);
    if (text === seenIn[key]) return false;
    seenIn[key] = text;
    if (raw === null) return false; // removed: what this tab holds stands
    apply(raw);
    return true;
  };

  // -- sound ----------------------------------------------------------------

  const audio = {
    ctx: null,
    gain: null,
    cycle: null,
    loop: null,
    test: null,
    supported() {
      return typeof (window.AudioContext || window.webkitAudioContext) === 'function';
    },
    /**
     * Create or wake the audio context. Browsers only let this succeed during
     * a tap, click or key press, so it is called from every button that starts
     * the timer; calling it at any other time is harmless.
     */
    arm() {
      try {
        if (!this.ctx || this.ctx.state === 'closed') {
          const AudioCtx = window.AudioContext || window.webkitAudioContext;
          if (!AudioCtx) return false;
          this.ctx = new AudioCtx();
          this.gain = this.ctx.createGain();
          this.gain.connect(this.ctx.destination);
          this.cycle = null;
          // Waking and resting take a moment; look again once they are done.
          this.ctx.onstatechange = () => sync();
        }
        this.gain.gain.value = volumeToGain(settings.volume);
        if (this.ctx.state !== 'running') this.ctx.resume()?.catch?.(() => {});
        return true;
      } catch {
        return false;
      }
    },
    running() {
      return Boolean(this.ctx && this.ctx.state === 'running');
    },
    source(loop) {
      if (!this.cycle) {
        const samples = alarmSamples(this.ctx.sampleRate);
        this.cycle = this.ctx.createBuffer(1, samples.length, this.ctx.sampleRate);
        this.cycle.getChannelData(0).set(samples);
      }
      const node = this.ctx.createBufferSource();
      node.buffer = this.cycle;
      node.loop = loop;
      node.connect(this.gain);
      return node;
    },
    /**
     * Ring for `seconds`. One looping buffer on the audio clock: no timers are
     * involved, so a throttled background tab cannot make it stutter.
     */
    startLoop(seconds) {
      this.stopLoop();
      if (!this.arm()) return;
      try {
        const node = this.source(true);
        node.start();
        node.stop(this.ctx.currentTime + Math.max(0.1, seconds));
        this.loop = node;
      } catch {
        this.loop = null;
      }
    },
    stopLoop() {
      this.silence('loop');
    },
    /** Play the alarm once, as a sample of how it sounds. */
    playOnce() {
      this.silence('test');
      if (!this.arm()) return;
      try {
        const node = this.source(false);
        node.onended = () => {
          if (this.test === node) this.test = null;
          sync();
        };
        node.start();
        this.test = node;
      } catch {
        this.test = null;
      }
    },
    silence(which) {
      const node = this[which];
      if (!node) return;
      this[which] = null;
      try {
        node.onended = null;
        node.stop();
        node.disconnect();
      } catch {
        /* it had already ended */
      }
    },
    setVolume() {
      if (this.gain) this.gain.gain.value = volumeToGain(settings.volume);
    },
    /** Nothing will play soon: let the audio hardware go back to sleep. */
    rest() {
      if (this.ctx && this.ctx.state === 'running' && !this.loop && !this.test) this.ctx.suspend()?.catch?.(() => {});
    },
  };

  // After a reload the timer is still running but no button has been pressed
  // on this page yet, so the browser would refuse to play the alarm. The first
  // tap or key press anywhere on the page unlocks it again.
  function onGesture(event) {
    // Not from the button that stops the alarm: the sound must not start up
    // for the instant between the key going down and the click that ends it.
    const target = event && event.target;
    if (target && typeof target.closest === 'function' && target.closest('[data-tm="stop-alarm"], [data-tm="banner-stop"]')) return;
    if (settings.sound && (timer.status === 'running' || ringing)) audio.arm();
  }
  function syncUnlock() {
    const want = settings.sound && (timer.status === 'running' || ringing) && audio.supported() && !audio.running();
    if (want === unlocking) return;
    unlocking = want;
    for (const type of ['pointerup', 'click', 'keydown']) {
      if (want) window.addEventListener(type, onGesture, true);
      else window.removeEventListener(type, onGesture, true);
    }
  }

  // -- vibration, notification, wake lock -------------------------------------

  function syncVibration(now) {
    const want = ringing && settings.vibrate && vibrationSupported();
    if (want && now >= vibrateAt) {
      // Chrome only vibrates once the page has been tapped; asking before that
      // just logs a warning.
      if (!navigator.userActivation || navigator.userActivation.hasBeenActive) {
        try {
          navigator.vibrate(VIBRATE_PATTERN);
          vibrated = true;
        } catch {
          /* not allowed: the sound and the screen still say it */
        }
      }
      vibrateAt = now + VIBRATE_EVERY_MS;
    } else if (!want && vibrated) {
      vibrated = false;
      vibrateAt = 0;
      try {
        navigator.vibrate(0);
      } catch {
        /* ignore */
      }
    }
  }

  const finishedText = (now) => whenText(t, fmt, 'finished', timer.finishedAt, now);

  function showNotification(now) {
    if (!settings.notify || typeof Notification === 'undefined' || Notification.permission !== 'granted') return;
    const title = t('timeUp');
    const options = { body: finishedText(now), tag: NOTIFY_TAG, icon: ICON_URL };
    try {
      const note = new Notification(title, options);
      note.onclick = () => {
        try {
          window.focus();
        } catch {
          /* ignore */
        }
        note.close();
      };
      notification = note;
    } catch {
      // Chrome on Android only shows notifications through a service worker.
      notification = 'worker';
      navigator.serviceWorker
        ?.getRegistration()
        .then((registration) => registration?.showNotification(title, options))
        .catch(() => {});
    }
  }

  function dismissNotification() {
    const note = notification;
    if (!note) return;
    notification = null;
    if (note === 'worker') {
      navigator.serviceWorker
        ?.getRegistration()
        .then((registration) => registration?.getNotifications({ tag: NOTIFY_TAG }))
        .then((list) => list?.forEach((n) => n.close()))
        .catch(() => {});
    } else {
      try {
        note.close();
      } catch {
        /* ignore */
      }
    }
  }

  // The screen stays on while the timer page is showing a running timer, so a
  // phone does not go to sleep before the alarm. The system drops the lock
  // whenever the tab is hidden; it is asked for again when the tab comes back.
  function syncWakeLock() {
    const want = settings.wake && views.size > 0 && visible() && (timer.status === 'running' || ringing);
    if (want && !sentinel && !wakePending && !wakeBlocked && wakeLockSupported()) {
      wakePending = true;
      navigator.wakeLock.request('screen').then(
        (lock) => {
          wakePending = false;
          sentinel = lock;
          lock.addEventListener('release', () => {
            if (sentinel === lock) sentinel = null;
          });
          syncWakeLock();
        },
        () => {
          // Battery saver or a browser rule said no. Do not ask again on every
          // tick; the next button press or return to the tab tries once more.
          wakePending = false;
          wakeBlocked = true;
        },
      );
    } else if (!want && sentinel) {
      const lock = sentinel;
      sentinel = null;
      lock.release().catch(() => {});
    }
  }

  // -- tab title --------------------------------------------------------------

  // The shell writes a new title whenever a page opens. Whatever it wrote is
  // the base; the remaining time goes in front of it and is taken off again
  // when the timer is no longer running.
  function syncTitle(now) {
    let prefix = '';
    if (timer.status === 'running') prefix = clock.countdown(timerRemaining(timer, now));
    else if (timer.status === 'done' && (timerShown() || !timer.seen)) prefix = t('timeUp');

    const current = document.title;
    if (titleShown === null || current !== titleShown) titleBase = current;
    const want = prefix ? `${prefix} · ${titleBase}` : titleBase;
    if (current !== want) document.title = want;
    titleShown = prefix ? want : null;
  }

  function restoreTitle() {
    if (titleShown !== null && document.title === titleShown) document.title = titleBase;
    titleShown = null;
  }

  // -- "time is up" when the timer is not on screen ------------------------------

  // On another tool's page, or on the stopwatch side of this one, a small bar
  // at the bottom says the time is up and offers the button that stops the
  // alarm. Nothing on the page itself moves, so a tap meant for "Lap" cannot
  // land on something else.
  function openTimer(event) {
    if (views.size === 0) {
      // The link leads to the timer page, which should open on the timer.
      showRequested = true;
      return;
    }
    event.preventDefault();
    for (const view of views) view.event('show');
    sync();
  }

  function syncBanner(now) {
    const show = !timerShown() && timer.status === 'done' && !timer.seen;
    if (!show) {
      if (banner) banner.el.remove();
      banner = null;
      return;
    }
    if (!banner) {
      const title = h('strong', { class: 'tm-banner__title', id: nextId('tm-banner') });
      const meta = h('span', { class: 'note' });
      const stop = h('button', { type: 'button', class: 'btn btn--primary', dataset: { tm: 'banner-stop' }, onclick: () => api.stopAlarm() });
      const link = h('a', { class: 'btn', href: '#/timer', onclick: openTimer });
      // Only the words are the alert. The buttons sit beside it, so that a
      // screen reader is not made to read everything out again when "Stop
      // alarm" turns into "Close" a minute later; the bar as a whole is a
      // named region, which makes it easy to find.
      const el = h(
        'div',
        { class: 'tm-banner', role: 'region', 'aria-labelledby': title.id, dataset: { tool: 'timer' } },
        h('span', { class: 'tm-banner__icon' }, icon(BELL_ICON, { size: 22 })),
        h('span', { class: 'tm-banner__text', role: 'alert' }, title, meta),
        h('span', { class: 'btn-row' }, stop, link),
      );
      document.body.append(el);
      banner = { el, title, meta, stop, link };
    }
    banner.el.dataset.ringing = String(ringing);
    setText(banner.title, t('timeUp'));
    setText(banner.meta, finishedText(now));
    setText(banner.stop, ringing ? t('stopAlarm') : tc('close'));
    setText(banner.link, t('openTimer'));
  }

  // -- keeping everything in step ----------------------------------------------

  // The 200 ms interval repaints and catches the end of the timer. Browsers
  // slow intervals in hidden tabs (to once a minute after a while), so the end
  // time also gets its own one-shot timeout, set from a button press or page
  // event rather than from another timer, which keeps it out of that throttle.
  function armDeadline() {
    clearTimeout(deadline);
    deadline = 0;
    if (timer.status !== 'running') return;
    deadline = setTimeout(() => {
      deadline = 0;
      sync();
    }, Math.max(0, timer.endAt - Date.now()));
  }

  /** Bring every side effect in line with the state. Safe to call at any time. */
  function sync(at) {
    const now = typeof at === 'number' ? at : Date.now();

    const advanced = timerAdvance(timer, now);
    if (advanced !== timer) {
      // The end time has passed while this page was open. Before saying so,
      // look at what is saved: while this tab slept (in the background, or in
      // the browser's back/forward cache) another tab may have stopped the
      // alarm, reset the timer or started a new one. Then there is nothing to
      // announce here, and nothing of this tab's to save over the newer state.
      timer = advanced;
      takeNews('timer', (raw) => {
        timer = reviveTimer(raw, now);
      });
      if (timer.status === 'done' && !timer.seen) {
        saveTimer();
        rings += 1;
        // Ring until one minute after the end time. If that minute is already
        // over (the computer was asleep), say so on screen but stay quiet.
        if (now - timer.finishedAt < RING_MS) {
          ringing = true;
          ringUntil = timer.finishedAt + RING_MS;
        }
        showNotification(now);
        pendingEvents.push('finished');
      } else if (timer.status === 'running') armDeadline();
    }
    if (ringing && (timer.status !== 'done' || timer.seen || now >= ringUntil)) ringing = false;
    // Looking at the finished timer counts as having seen it.
    if (timer.status === 'done' && !timer.seen && !ringing && timerShown() && visible()) {
      timer = timerSeen(timer);
      saveTimer();
    }
    if (notification && !(timer.status === 'done' && !timer.seen)) dismissNotification();

    const wantsTick = timer.status === 'running' || ringing;
    if (wantsTick && !interval) interval = setInterval(() => sync(), TICK_MS);
    else if (!wantsTick && interval) {
      clearInterval(interval);
      interval = 0;
    }
    if (timer.status !== 'running' && deadline) {
      clearTimeout(deadline);
      deadline = 0;
    }

    const wantsSound = ringing && settings.sound;
    if (wantsSound && !audio.loop) audio.startLoop((ringUntil - now) / 1000);
    else if (!wantsSound && audio.loop) audio.stopLoop();
    if (timer.status !== 'running' && !ringing) audio.rest();
    syncUnlock();
    syncVibration(now);
    syncWakeLock();
    syncTitle(now);
    syncBanner(now);

    for (const view of views) view.change(now);
    if (pendingEvents.length) {
      const events = pendingEvents;
      pendingEvents = [];
      for (const type of events) for (const view of views) view.event(type);
    }
  }

  /** A button was pressed: take the new timer state and act on it. */
  function commit(next) {
    const changed = next !== timer;
    timer = next;
    if (changed) saveTimer();
    if (settings.sound && timer.status === 'running') audio.arm();
    wakeBlocked = false;
    armDeadline();
    sync();
    return changed;
  }

  function commitWatch(next) {
    const changed = next !== watch;
    watch = next;
    if (changed) saveWatch();
    sync();
    return changed;
  }

  // Another tab on this site changed the timer, the stopwatch or a setting:
  // take it over, so two tabs never disagree and "Stop alarm" works from both.
  function adopt() {
    const now = Date.now();
    // First let our own clock catch up, so a finish here still rings here
    // (sync() itself checks that the timer is still the one that is saved).
    sync(now);
    const news = [
      takeNews('timer', (raw) => {
        timer = reviveTimer(raw, now);
      }),
      takeNews('stopwatch', (raw) => {
        watch = reviveStopwatch(raw, now);
      }),
      takeNews('settings', (raw) => {
        settings = reviveSettings(raw);
        audio.setVolume();
      }),
    ];
    if (!news.includes(true)) return;
    armDeadline();
    sync(now);
  }

  // The tab is on screen again (or back from the back/forward cache). It may
  // have slept through changes made in another tab without being told.
  function wake() {
    wakeBlocked = false;
    adopt();
    armDeadline();
    sync();
  }

  // One set of page-wide listeners for the life of the page: the engine is
  // created once, so these can never pile up.
  document.addEventListener('visibilitychange', wake);
  window.addEventListener('pageshow', wake);
  window.addEventListener('hashchange', () => sync());
  window.addEventListener('storage', adopt);
  // The language was switched while another tool is open: the shell has just
  // written a new tab title, and the bar at the bottom needs the new words.
  if (typeof MutationObserver === 'function') {
    new MutationObserver(() => sync()).observe(document.documentElement, { attributes: true, attributeFilter: ['lang'] });
  }

  const api = {
    get timer() {
      return timer;
    },
    get watch() {
      return watch;
    },
    get settings() {
      return settings;
    },
    get ringing() {
      return ringing;
    },
    get clock() {
      return clock;
    },
    /** Take the strings and formatters of the language now in use. */
    use(next) {
      ({ t, tc, fmt, store } = next);
      clock = localeClock(next.locale);
    },
    /** Connect the timer page. Returns the function that disconnects it. */
    attach(view) {
      views.add(view);
      wakeBlocked = false;
      armDeadline();
      sync();
      return () => {
        views.delete(view);
        sync();
        restoreTitle();
      };
    },
    setDuration: (ms) => commit(timerSet(timer, ms)),
    start: (ms) => commit(timerStart(timer, ms, Date.now())),
    pause: () => commit(timerPause(timer, Date.now())),
    resume: () => commit(timerResume(timer, Date.now())),
    addMinute: () => commit(timerAdd(timer, 60000, Date.now())),
    reset: () => commit(timerReset(timer)),
    restart: () => commit(timerRestart(timer, Date.now())),
    stopAlarm: () => commit(timerSeen(timer)),
    watchStart: () => commitWatch(swStart(watch, Date.now())),
    watchStop: () => commitWatch(swStop(watch, Date.now())),
    watchLap: () => commitWatch(swLap(watch, Date.now())),
    watchReset: () => commitWatch(swReset()),
    setSetting(key, value) {
      settings = reviveSettings({ ...settings, [key]: value });
      store.set('settings', settings);
      note('settings');
      audio.setVolume();
      if (key === 'sound' && value && (timer.status === 'running' || ringing)) audio.arm();
      wakeBlocked = false;
      sync();
    },
    testSound() {
      audio.playOnce();
    },
    /** Look at the clock again and set everything going that should be going. */
    wake,
    /** True once after "Open timer" was pressed on another page. */
    takeShowRequest() {
      const requested = showRequested;
      showRequested = false;
      return requested;
    },
    /** For the tests: what is switched on right now. */
    inspect() {
      return {
        status: timer.status,
        ringing,
        rings,
        interval: Boolean(interval),
        deadline: Boolean(deadline),
        views: views.size,
        banner: Boolean(banner),
        loop: Boolean(audio.loop),
        audio: audio.ctx ? audio.ctx.state : 'none',
        unlocking,
      };
    },
  };

  // A timer that ended while the page was closed is shown as finished at the
  // time it ended, without any sound: nobody is expecting an alarm now.
  saveTimer();
  return api;
}

function getEngine(ctx) {
  if (!engine) engine = createEngine(ctx);
  else engine.use(ctx);
  return engine;
}

/** For the tests: the engine's switches, or null before the tool was opened. */
export function inspectEngine() {
  return engine ? engine.inspect() : null;
}

function loadStyles() {
  const CSS = new URL('./tool.css', import.meta.url).href;
  if (!document.querySelector(`link[href="${CSS}"]`)) document.head.append(h('link', { rel: 'stylesheet', href: CSS }));
}

/**
 * Carry on with a stored timer without opening the timer page. The engine
 * normally starts when the timer page is first opened; a page that was
 * reloaded on another tool can call this (with the ctx that mount() would get)
 * so the tab title, the alarm and the "time is up" bar work there as well.
 */
export function resume(ctx) {
  loadStyles();
  getEngine(ctx).wake();
}

function askNotificationPermission() {
  return new Promise((resolve) => {
    let settled = false;
    const done = (permission) => {
      if (settled) return;
      settled = true;
      resolve(typeof permission === 'string' ? permission : Notification.permission);
    };
    try {
      // Old Safari takes a callback; everything else returns a promise.
      const result = Notification.requestPermission(done);
      if (result && typeof result.then === 'function') result.then(done, () => done('denied'));
    } catch {
      done('denied');
    }
  });
}

// ------------------------------------------------------------------ view ----

export default {
  mount(root, ctx) {
    const { t, tc, fmt, store } = ctx;

    loadStyles();

    const core = getEngine(ctx);
    const clock = core.clock;
    const whole = (n) => fmt.number(n, { useGrouping: false, maximumFractionDigits: 0 });

    let mode = store.get('mode') === 'stopwatch' ? 'stopwatch' : 'timer';
    // "Open timer" on the bar that says the time is up leads to the timer,
    // whichever of the two was showing when the page was last open.
    if (core.takeShowRequest()) mode = 'timer';
    let invalid = false; // a time box holds something that is not a number
    let shownSet = null; // the duration the three boxes currently spell out
    let metaKey = '';
    let lapsKey = null;
    let frame = 0;
    let sayFrame = 0;
    let sayTimer = 0;

    // State changes are announced here; the ticking display itself is not a
    // live region, or a screen reader would read out every second.
    // Each one is taken away again after a few seconds: left in the page, a
    // "Timer started" would still be found there, by someone reading on with
    // a screen reader, long after that timer had finished.
    const status = h('p', { class: 'visually-hidden', role: 'status' });
    function say(text) {
      status.textContent = '';
      cancelAnimationFrame(sayFrame);
      clearTimeout(sayTimer);
      sayFrame = requestAnimationFrame(() => {
        status.textContent = text;
        sayTimer = setTimeout(() => {
          status.textContent = '';
        }, SAID_FOR_MS);
      });
    }

    const button = (label, attrs = {}) => h('button', { type: 'button', class: 'btn', ...attrs }, label);

    // ------------------------------------------------------- timer: display --

    const tStatusText = h('span');
    const tBell = h('span', { class: 'tm-status__icon', hidden: true }, icon(BELL_ICON, { size: 22 }));
    const tStatus = h('p', { class: 'result__label tm-status', id: nextId('tm-status'), tabindex: '-1' }, tBell, tStatusText);
    const tDisplay = h('p', {
      class: 'result__value tm-display ltr',
      role: 'timer',
      'aria-live': 'off',
      'aria-labelledby': tStatus.id,
      dataset: { tm: 'display' },
    });
    const tBar = h('div', { class: 'tm-progress__bar' });
    const tProgress = h(
      'div',
      { class: 'tm-progress', role: 'progressbar', 'aria-label': t('progressLabel'), 'aria-valuemin': '0', 'aria-valuemax': '100', 'aria-valuenow': '0' },
      tBar,
    );
    const tMeta = h('p', { class: 'note tm-meta', dataset: { tm: 'meta' } });

    const tGo = button('', { class: 'btn btn--primary', dataset: { tm: 'go' }, onclick: onGo });
    const tStopAlarm = button(t('stopAlarm'), {
      class: 'btn btn--primary',
      dataset: { tm: 'stop-alarm' },
      onclick: () => {
        if (core.stopAlarm()) say(t('saidAlarmStopped'));
      },
    });
    const tRestart = button(t('restart'), {
      dataset: { tm: 'restart' },
      onclick: () => {
        if (core.restart()) say(t('saidStarted'));
      },
    });
    const tAdd = button(t('addMinute'), {
      dataset: { tm: 'add' },
      onclick: () => {
        if (core.addMinute()) say(t('saidAdded'));
      },
    });
    const tReset = button(tc('reset'), {
      dataset: { tm: 'reset' },
      onclick: () => {
        if (core.reset()) say(t('saidReset'));
      },
    });

    function onGo() {
      const state = core.timer.status;
      if (state === 'idle') startFromBoxes();
      else if (state === 'running') {
        if (core.pause() && core.timer.status === 'paused') say(t('saidPaused'));
      } else if (state === 'paused') {
        if (core.resume()) say(t('saidStarted'));
      }
    }

    const tMain = h(
      'section',
      { class: 'panel stack tm-main', dataset: { tm: 'timer' } },
      h('div', { class: 'result' }, tStatus, tDisplay),
      h('div', { class: 'stack stack--tight' }, tProgress, tMeta),
      h('div', { class: 'btn-row' }, tGo, tStopAlarm, tRestart, tAdd, tReset),
    );

    // ------------------------------------------------------- timer: setting --

    const boxError = h('p', { class: 'error', id: nextId('tm-error'), hidden: true }, t('invalidTime'));
    const zeroHint = h('p', { class: 'hint', id: nextId('tm-hint'), hidden: true }, t('zeroHint'));
    const boxes = {};
    const boxFields = [
      ['h', t('hours')],
      ['m', t('minutes')],
      ['s', t('seconds')],
    ].map(([key, label]) => {
      const input = numberInput({
        locale: ctx.locale,
        allowNegative: false,
        inputmode: 'numeric',
        enterkeyhint: 'go',
        maxlength: '6',
        dataset: { tm: `box-${key}` },
      });
      input.addEventListener('focus', () => input.select());
      input.addEventListener('input', onBoxInput);
      // Leaving a box tidies all three: "90" minutes becomes 1 hour 30.
      input.addEventListener('change', () => {
        if (!invalid) writeBoxes(core.timer.set);
      });
      input.addEventListener('keydown', (event) => {
        if (event.key !== 'Enter' || event.isComposing) return;
        event.preventDefault();
        startFromBoxes();
      });
      boxes[key] = input;
      return field(label, input);
    });

    function writeBoxes(ms) {
      const parts = msToParts(ms);
      for (const key of ['h', 'm', 's']) {
        boxes[key].value = whole(parts[key]);
        boxes[key].removeAttribute('aria-invalid');
        boxes[key].removeAttribute('aria-describedby');
      }
      boxError.hidden = true;
      invalid = false;
      shownSet = ms;
    }

    function onBoxInput() {
      const parts = {};
      const wasInvalid = invalid;
      invalid = false;
      for (const key of ['h', 'm', 's']) {
        const input = boxes[key];
        const n = input.value.trim() === '' ? 0 : readNumber(input);
        const ok = Number.isFinite(n) && n >= 0;
        if (ok) {
          input.removeAttribute('aria-invalid');
          input.removeAttribute('aria-describedby');
        } else {
          input.setAttribute('aria-invalid', 'true');
          input.setAttribute('aria-describedby', boxError.id);
          invalid = true;
        }
        parts[key] = ok ? n : 0;
      }
      boxError.hidden = !invalid;
      // Said once when the mistake appears, not on every key after it.
      if (invalid && !wasInvalid) say(t('invalidTime'));
      if (invalid) paint(Date.now());
      else {
        shownSet = partsToMs(parts);
        if (!core.setDuration(shownSet)) paint(Date.now());
      }
    }

    // Starting hides the boxes and presets, which can leave a phone scrolled
    // past the read-out. Bring it back into view.
    function started() {
      say(t('saidStarted'));
      tMain.scrollIntoView({ block: 'nearest' });
    }

    function startFromBoxes() {
      if (invalid || core.timer.status !== 'idle' || !(core.timer.set > 0)) return;
      if (core.start(core.timer.set)) started();
    }

    // "5 min", worded by the browser for the language in use. Intl directly,
    // not ctx.fmt: on a browser too old to format units (Safari before 14.1)
    // the shared formatter answers "5 minute" in every language, and here the
    // tool has its own translated wording for that case.
    const minutesLabel = (minutes) => {
      try {
        return new Intl.NumberFormat(ctx.locale, { style: 'unit', unit: 'minute' }).format(minutes);
      } catch {
        return t('minutesShort', { n: whole(minutes) });
      }
    };
    const presetsTitle = h('h3', { class: 'label', id: nextId('tm-presets') }, t('quickStart'));
    const presets = h(
      'div',
      { class: 'tm-presets', role: 'group', 'aria-labelledby': presetsTitle.id },
      PRESET_MINUTES.map((minutes) =>
        button(minutesLabel(minutes), {
          dataset: { tm: 'preset', minutes: String(minutes) },
          onclick: () => {
            if (core.start(minutes * 60000)) started();
          },
        }),
      ),
    );

    const tSetup = h(
      'section',
      { class: 'panel stack', dataset: { tm: 'setup' } },
      h('h2', { class: 'panel__title' }, t('setTitle')),
      h('div', { class: 'stack stack--tight' }, h('div', { class: 'tm-boxes' }, boxFields), boxError, zeroHint),
      h('div', { class: 'stack stack--tight' }, presetsTitle, presets),
    );

    // --------------------------------------------------------- timer: alarm --

    const check = (label, checked, onchange, attrs = {}) => {
      const input = h('input', { type: 'checkbox', checked, ...attrs });
      input.addEventListener('change', () => onchange(input));
      return { input, el: h('label', { class: 'check' }, input, h('span', null, label)) };
    };

    const percent = (v) => fmt.number(v / 100, { style: 'percent' });
    const volume = h('input', { type: 'range', min: '10', max: '100', step: '10', dataset: { tm: 'volume' } });
    volume.value = String(core.settings.volume);
    volume.setAttribute('aria-valuetext', percent(core.settings.volume));
    volume.addEventListener('input', () => {
      const value = Number(volume.value);
      volume.setAttribute('aria-valuetext', percent(value));
      core.setSetting('volume', value);
    });
    const testSound = button(t('testSound'), { dataset: { tm: 'test-sound' }, onclick: () => core.testSound() });
    const sound = check(t('sound'), core.settings.sound, (input) => core.setSetting('sound', input.checked), { dataset: { tm: 'sound' } });

    const vibrate = vibrationSupported()
      ? check(t('vibrate'), core.settings.vibrate, (input) => core.setSetting('vibrate', input.checked), { dataset: { tm: 'vibrate' } })
      : null;

    // Permission is asked for only when the person ticks this box, never on load.
    const notifyBlocked = h('p', { class: 'error', id: nextId('tm-notify'), hidden: true }, t('notifyBlocked'));
    let notify = null;
    if (typeof Notification !== 'undefined') {
      const allowed = () => Notification.permission === 'granted';
      if (core.settings.notify && !allowed()) core.setSetting('notify', false); // permission was taken away since
      notify = check(
        t('notify'),
        core.settings.notify,
        async (input) => {
          notifyBlocked.hidden = true;
          input.removeAttribute('aria-describedby');
          if (!input.checked) {
            core.setSetting('notify', false);
            return;
          }
          let permission = Notification.permission;
          // Switched off while the browser asks, so that it is not asked twice.
          // Every browser then moves the keyboard focus from the box to the
          // page itself; it is given back with the answer, so the explanation
          // is read out and Tab goes on from here.
          let refocus = false;
          if (permission === 'default') {
            refocus = document.activeElement === input;
            input.disabled = true;
            permission = await askNotificationPermission();
            input.disabled = false;
          }
          const ok = permission === 'granted';
          core.setSetting('notify', ok);
          input.checked = ok;
          if (permission === 'denied') {
            notifyBlocked.hidden = false;
            input.setAttribute('aria-describedby', notifyBlocked.id);
          }
          const lost = !document.activeElement || document.activeElement === document.body;
          if (refocus && lost && input.isConnected) input.focus();
        },
        { dataset: { tm: 'notify' } },
      );
    }

    const awake = wakeLockSupported()
      ? check(t('keepAwake'), core.settings.wake, (input) => core.setSetting('wake', input.checked), { dataset: { tm: 'wake' } })
      : null;

    const tAlarm = h(
      'section',
      { class: 'panel stack', dataset: { tm: 'alarm' } },
      h('h2', { class: 'panel__title' }, t('alarmTitle')),
      h(
        'div',
        { class: 'stack stack--tight' },
        sound.el,
        h('div', { class: 'row tm-volume' }, field(t('volume'), volume), testSound),
        vibrate && vibrate.el,
        notify && notify.el,
        notify && notifyBlocked,
        awake && awake.el,
      ),
      h('p', { class: 'note' }, t('keepOpenHint')),
    );

    const timerView = h('div', { class: 'tm-layout', dataset: { tm: 'timer-view' } }, tMain, h('div', { class: 'stack' }, tSetup, tAlarm));

    // ------------------------------------------------------------ stopwatch --

    const wStatus = h('p', { class: 'result__label tm-status', id: nextId('tm-status'), tabindex: '-1' });
    const wDisplay = h('p', {
      class: 'result__value tm-display ltr',
      role: 'timer',
      'aria-live': 'off',
      'aria-labelledby': wStatus.id,
      dataset: { tm: 'watch-display' },
    });
    const wLapName = h('span');
    const wLapTime = h('span', { class: 'ltr tm-lapline__time' });
    const wLapLine = h('p', { class: 'note tm-meta tm-lapline', dataset: { tm: 'current-lap' } }, wLapName, wLapTime);

    const wGo = button('', {
      class: 'btn btn--primary',
      dataset: { tm: 'watch-go' },
      onclick: () => {
        if (core.watch.status === 'running') {
          if (core.watchStop()) say(t('saidSwStopped'));
        } else if (core.watchStart()) say(t('saidSwStarted'));
      },
    });
    const wLap = button(t('lap'), {
      dataset: { tm: 'lap' },
      onclick: () => {
        if (!core.watchLap()) return;
        const row = lapRows(core.watch.laps)[0];
        say(t('saidLap', { n: whole(row.n), time: clock.stopwatch(row.lap) }));
      },
    });
    const wReset = button(tc('reset'), {
      dataset: { tm: 'watch-reset' },
      onclick: () => {
        if (core.watchReset()) say(t('saidSwReset'));
      },
    });

    const wMain = h(
      'section',
      { class: 'panel stack tm-main', dataset: { tm: 'watch' } },
      h('div', { class: 'result' }, wStatus, wDisplay),
      wLapLine,
      h('div', { class: 'btn-row' }, wGo, wLap, wReset),
    );

    const lapsTitle = h('h2', { class: 'panel__title', id: nextId('tm-laps') }, t('lapsTitle'));
    const copyLaps = h(
      'button',
      {
        type: 'button',
        class: 'btn btn--quiet',
        dataset: { tm: 'copy-laps' },
        onclick: () => ctx.copy(lapsToText(core.watch.laps, [t('lap'), t('lapTime'), t('total')], clock.stopwatch)),
      },
      icon(COPY_ICON, { size: 18 }),
      h('span', null, t('copyLaps')),
    );
    const lapsEmpty = h('p', { class: 'note' }, t('noLaps'));
    const lapsBody = h('tbody');
    const lapsTable = h(
      'div',
      { class: 'table-wrap', hidden: true },
      h(
        'table',
        { class: 'table tm-laps', 'aria-labelledby': lapsTitle.id },
        h(
          'thead',
          null,
          h('tr', null, h('th', { scope: 'col' }, t('lap')), h('th', { scope: 'col', class: 'num' }, t('lapTime')), h('th', { scope: 'col', class: 'num' }, t('total'))),
        ),
        lapsBody,
      ),
    );
    const wLaps = h(
      'section',
      { class: 'panel stack tm-lapspanel', dataset: { tm: 'laps' } },
      h('div', { class: 'row row--center row--between' }, lapsTitle, copyLaps),
      lapsEmpty,
      lapsTable,
    );

    const watchView = h('div', { class: 'tm-layout', dataset: { tm: 'watch-view' } }, wMain, wLaps);

    // ---------------------------------------------------------------- paint --

    function paintTimer(now) {
      const tm = core.timer;
      const state = tm.status;
      const ringing = core.ringing;
      setData(tMain, 'state', state);
      setData(tMain, 'ringing', String(ringing));

      setText(tStatusText, { idle: t('duration'), running: t('timeLeft'), paused: t('paused'), done: t('timeUp') }[state]);
      tBell.hidden = state !== 'done';

      const left = timerRemaining(tm, now);
      const hours = (state === 'idle' ? tm.set : tm.total) >= 3600000;
      const text = state === 'idle' && invalid ? '--:--' : clock.countdown(left, hours);
      setText(tDisplay, text);
      setData(tDisplay, 'size', sizeOf(text));

      // The bar moves smoothly; what assistive technology is told moves in
      // steps of five, so it is not flooded with updates.
      const progress = timerProgress(tm, now);
      tBar.style.inlineSize = `${Math.round(progress * 10000) / 100}%`;
      const coarse = String(Math.floor(progress * 20 + 1e-9) * 5);
      if (tProgress.getAttribute('aria-valuenow') !== coarse) tProgress.setAttribute('aria-valuenow', coarse);

      // (The wording depends on whether that is today, so midnight changes it.)
      const key = `${state}:${tm.endAt}:${tm.finishedAt}:${new Date(now).getDate()}`;
      if (key !== metaKey) {
        metaKey = key;
        if (state === 'running') setText(tMeta, whenText(t, fmt, 'ends', tm.endAt, now));
        else if (state === 'done') setText(tMeta, whenText(t, fmt, 'finished', tm.finishedAt, now));
        else setText(tMeta, '');
      }

      setText(tGo, state === 'running' ? t('pause') : state === 'paused' ? t('resume') : tc('start'));
      tGo.hidden = state === 'done';
      tGo.disabled = state === 'idle' && (invalid || !(tm.set > 0));
      // A switched-off Start button says why.
      const why = !tGo.disabled ? null : invalid ? boxError.id : zeroHint.id;
      if (tGo.getAttribute('aria-describedby') !== why) {
        if (why) tGo.setAttribute('aria-describedby', why);
        else tGo.removeAttribute('aria-describedby');
      }
      tStopAlarm.hidden = !(state === 'done' && ringing);
      tRestart.hidden = state !== 'done';
      tRestart.classList.toggle('btn--primary', !ringing);
      tAdd.hidden = !(state === 'running' || state === 'paused');
      // Only while a whole minute still fits under 99:59:59.
      tAdd.disabled = left > MAX_TIMER_MS - 60000;
      tReset.hidden = state === 'idle';

      tSetup.hidden = state !== 'idle';
      zeroHint.hidden = !(state === 'idle' && !invalid && tm.set === 0);
      // Show a duration that changed elsewhere (a preset, another tab), but
      // never rewrite a box while the person is typing in it. Once a timer is
      // under way the boxes are out of sight, and a mistake left in one of
      // them (then a preset was pressed) is cleared away.
      if (state !== 'idle') {
        if (invalid || shownSet !== tm.set) writeBoxes(tm.set);
      } else if (shownSet !== tm.set && !Object.values(boxes).includes(document.activeElement)) writeBoxes(tm.set);

      volume.disabled = !core.settings.sound;
      testSound.disabled = !core.settings.sound;
      if (sound.input.checked !== core.settings.sound) sound.input.checked = core.settings.sound;
      if (volume.value !== String(core.settings.volume)) volume.value = String(core.settings.volume);
      // The same for notifications (the browser's answer can come after a
      // language switch has built a new box), except while the browser asks.
      if (notify && !notify.input.disabled && notify.input.checked !== core.settings.notify) notify.input.checked = core.settings.notify;
    }

    function paintWatchClock(now) {
      const sw = core.watch;
      const elapsed = swElapsed(sw, now);
      const text = clock.stopwatch(elapsed);
      setText(wDisplay, text);
      setData(wDisplay, 'size', sizeOf(text));
      // The lap now being timed. The line is always there, so the first lap
      // does not push the buttons down.
      setText(wLapTime, sw.laps.length ? clock.stopwatch(elapsed - sw.laps[sw.laps.length - 1]) : '');
    }

    function paintWatch(now) {
      const sw = core.watch;
      setData(wMain, 'state', sw.status);
      setText(wStatus, sw.status === 'stopped' ? t('stopped') : t('elapsed'));
      setText(wLapName, sw.laps.length ? t('lapN', { n: whole(sw.laps.length + 1) }) : '');
      paintWatchClock(now);

      setText(wGo, sw.status === 'running' ? tc('stop') : sw.status === 'stopped' ? t('resume') : tc('start'));
      wLap.disabled = sw.status !== 'running' || sw.laps.length >= MAX_LAPS;
      wReset.disabled = sw.status !== 'stopped';

      const key = sw.laps.length ? `${sw.laps.length}:${sw.laps[sw.laps.length - 1]}` : '';
      if (key !== lapsKey) {
        lapsKey = key;
        const rows = lapRows(sw.laps);
        lapsEmpty.hidden = rows.length > 0;
        lapsTable.hidden = rows.length === 0;
        copyLaps.disabled = rows.length === 0;
        clear(lapsBody).append(
          ...rows.map((row) =>
            h(
              'tr',
              { dataset: row.mark ? { lap: String(row.n), mark: row.mark } : { lap: String(row.n) } },
              h('th', { scope: 'row' }, whole(row.n)),
              h(
                'td',
                { class: 'num' },
                h(
                  'span',
                  { class: 'tm-laps__time' },
                  row.mark ? h('span', { class: `tm-tag tm-tag--${row.mark}` }, t(row.mark)) : null,
                  h('span', { class: 'ltr' }, clock.stopwatch(row.lap)),
                ),
              ),
              h('td', { class: 'num' }, h('span', { class: 'ltr' }, clock.stopwatch(row.total))),
            ),
          ),
        );
      }
    }

    // The stopwatch shows hundredths, so it repaints every frame — but only
    // while it is running, on screen and in a visible tab.
    const animating = () => mode === 'stopwatch' && core.watch.status === 'running' && document.visibilityState === 'visible';
    function tick() {
      frame = 0;
      if (!animating()) return;
      paintWatchClock(Date.now());
      frame = requestAnimationFrame(tick);
    }

    function paint(now) {
      // A button that is about to disappear may hold the keyboard focus.
      const focused = document.activeElement;
      paintTimer(now);
      paintWatch(now);
      if (animating() && !frame) frame = requestAnimationFrame(tick);
      if (focused instanceof HTMLElement && root.contains(focused) && (focused.disabled || focused.closest('[hidden]'))) {
        // Move it to the status line, not to another button: a second press of
        // Enter must never start, stop or reset something by accident.
        (mode === 'timer' ? tStatus : wStatus).focus({ preventScroll: true });
      }
    }

    function showMode(next, { save = true } = {}) {
      mode = next;
      if (save) store.set('mode', mode);
      timerView.hidden = mode !== 'timer';
      watchView.hidden = mode !== 'stopwatch';
      const radio = modes.querySelector(`input[value="${mode}"]`);
      if (radio && !radio.checked) radio.checked = true;
      paint(Date.now());
    }

    const modes = segmented(
      t('modeLabel'),
      [
        { value: 'timer', label: t('modeTimer') },
        { value: 'stopwatch', label: t('modeStopwatch') },
      ],
      {
        value: mode,
        onchange: (value) => {
          showMode(value);
          core.wake(); // the "time is up" bar depends on which side is showing
        },
      },
    );

    root.append(h('div', { class: 'stack' }, modes, timerView, watchView, status));
    writeBoxes(core.timer.set);
    showMode(mode, { save: false });

    const detach = core.attach({
      change: paint,
      showsTimer: () => mode === 'timer',
      event(type) {
        if (type === 'show') {
          // "Open timer" was pressed on the bar while the stopwatch was showing.
          showMode('timer');
          tStatus.focus({ preventScroll: true });
          tMain.scrollIntoView({ block: 'nearest' });
        } else if (type === 'finished' && mode === 'timer') {
          // (On the stopwatch side the bar says it, and nothing here moves.)
          say(t('timeUp'));
          tMain.scrollIntoView({ block: 'nearest' });
        }
      },
    });

    const onVisible = () => paint(Date.now());
    document.addEventListener('visibilitychange', onVisible);

    return () => {
      document.removeEventListener('visibilitychange', onVisible);
      cancelAnimationFrame(frame);
      cancelAnimationFrame(sayFrame);
      clearTimeout(sayTimer);
      frame = 0;
      detach();
    };
  },
};

// Date calculator: the days between two dates, a date plus or minus some time,
// and the facts about one date (weekday, ISO week, day of the year, age).
//
// A date here is a plain calendar date { y, m, d } (m is 1–12) in the
// proleptic Gregorian calendar, and all arithmetic is done on whole-day
// numbers (days since 1970-01-01, the same count Date.UTC uses). No clock time
// and no time zone is ever involved, so daylight saving time and the visitor's
// time zone cannot move a result by a day. Only "today" looks at the visitor's
// clock, and only to read their local calendar date.

import { h, field, select, segmented, copyButton, numberInput, readNumber, clear } from '../../assets/js/ui.js';

export const MIN_YEAR = 1;
export const MAX_YEAR = 9999;

/** Weekend choices, as day-of-week numbers (0 = Sunday … 6 = Saturday). */
export const WEEKENDS = {
  'sat-sun': [6, 0],
  'fri-sat': [5, 6],
  sun: [0],
};

// ------------------------------------------------------------ calendar ----

export function isLeapYear(y) {
  return (y % 4 === 0 && y % 100 !== 0) || y % 400 === 0;
}

export function daysInMonth(y, m) {
  if (m === 2) return isLeapYear(y) ? 29 : 28;
  return m === 4 || m === 6 || m === 9 || m === 11 ? 30 : 31;
}

/** "YYYY-MM-DD" (what <input type="date"> gives) -> { y, m, d }, or null. */
export function parseISODate(text) {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(text ?? '').trim());
  if (!match) return null;
  const y = Number(match[1]);
  const m = Number(match[2]);
  const d = Number(match[3]);
  if (y < MIN_YEAR || y > MAX_YEAR || m < 1 || m > 12 || d < 1 || d > daysInMonth(y, m)) return null;
  return { y, m, d };
}

export function formatISODate({ y, m, d }) {
  return `${String(y).padStart(4, '0')}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
}

/** Days since 1970-01-01 for a calendar date (negative before it). */
export function toDayNumber({ y, m, d }) {
  // Count from 1 March so the leap day is the last day of the "year".
  const yy = m <= 2 ? y - 1 : y;
  const era = Math.floor(yy / 400);
  const yearOfEra = yy - era * 400;
  const dayOfYearFromMarch = Math.floor((153 * (m > 2 ? m - 3 : m + 9) + 2) / 5) + d - 1;
  const dayOfEra = yearOfEra * 365 + Math.floor(yearOfEra / 4) - Math.floor(yearOfEra / 100) + dayOfYearFromMarch;
  return era * 146097 + dayOfEra - 719468;
}

/** The calendar date for a day number. */
export function fromDayNumber(n) {
  const z = n + 719468;
  const era = Math.floor(z / 146097);
  const dayOfEra = z - era * 146097;
  const yearOfEra = Math.floor((dayOfEra - Math.floor(dayOfEra / 1460) + Math.floor(dayOfEra / 36524) - Math.floor(dayOfEra / 146096)) / 365);
  const dayOfYearFromMarch = dayOfEra - (365 * yearOfEra + Math.floor(yearOfEra / 4) - Math.floor(yearOfEra / 100));
  const mp = Math.floor((5 * dayOfYearFromMarch + 2) / 153);
  const d = dayOfYearFromMarch - Math.floor((153 * mp + 2) / 5) + 1;
  const m = mp < 10 ? mp + 3 : mp - 9;
  return { y: yearOfEra + era * 400 + (m <= 2 ? 1 : 0), m, d };
}

/**
 * A Date at 00:00 UTC on that calendar day, for Intl formatting with
 * timeZone: 'UTC'. setUTCFullYear is used because Date.UTC(5, 0, 1) means 1905.
 */
export function toUTCDate({ y, m, d }) {
  const date = new Date(0);
  date.setUTCFullYear(y, m - 1, d);
  return date;
}

/** The visitor's local calendar date. */
export function todayLocal(now = new Date()) {
  return { y: now.getFullYear(), m: now.getMonth() + 1, d: now.getDate() };
}

export function compareDates(a, b) {
  return a.y - b.y || a.m - b.m || a.d - b.d;
}

/** Whole days from a to b (negative when b is earlier). */
export function diffDays(a, b) {
  return toDayNumber(b) - toDayNumber(a);
}

function weekdayOfDayNumber(n) {
  return (((n + 4) % 7) + 7) % 7; // 1970-01-01 was a Thursday
}

/** 0 = Sunday … 6 = Saturday. */
export function dayOfWeek(date) {
  return weekdayOfDayNumber(toDayNumber(date));
}

/** 1 for 1 January … 365 or 366 for 31 December. */
export function dayOfYear(date) {
  return toDayNumber(date) - toDayNumber({ y: date.y, m: 1, d: 1 }) + 1;
}

/**
 * ISO 8601 week date: weeks start on Monday and week 1 is the week with the
 * year's first Thursday (equivalently, the week containing 4 January).
 * Returns { year, week, weekday } with weekday 1 = Monday … 7 = Sunday; `year`
 * is the week-numbering year, which differs from the calendar year for a few
 * days around New Year.
 */
export function isoWeek(date) {
  const n = toDayNumber(date);
  const weekday = weekdayOfDayNumber(n) || 7;
  const thursday = n - weekday + 4; // the Thursday of this date's week decides the year
  const year = fromDayNumber(thursday).y;
  const week = Math.floor((thursday - toDayNumber({ y: year, m: 1, d: 1 })) / 7) + 1;
  return { year, week, weekday };
}

/**
 * Shift a date by whole months, keeping the day of the month where it exists
 * and falling back to the month's last day where it does not
 * (31 January + 1 month = 28 or 29 February).
 */
export function addMonths(date, count) {
  const index = date.y * 12 + (date.m - 1) + count;
  const y = Math.floor(index / 12);
  const m = index - y * 12 + 1;
  const last = daysInMonth(y, m);
  return { date: { y, m, d: Math.min(date.d, last) }, clamped: date.d > last };
}

/**
 * Calendar difference in years, months and days, the way people count ages.
 * A month is complete only when the start date's day number comes round again:
 * 31 Jan -> 28 Feb is 28 days, not a month. The leftover days are counted from
 * the start date moved on by the whole months, clamped to the end of a short
 * month: 31 Jan -> 1 Mar is 1 month (to "31 Feb" = 28 Feb) and 1 day.
 * The order of the arguments does not matter; `reversed` says b was earlier.
 */
export function diffCalendar(a, b) {
  const reversed = compareDates(a, b) > 0;
  const from = reversed ? b : a;
  const to = reversed ? a : b;
  let total = (to.y - from.y) * 12 + (to.m - from.m);
  if (to.d < from.d) total -= 1;
  const anchor = addMonths(from, total).date;
  return { years: Math.floor(total / 12), months: total % 12, days: toDayNumber(to) - toDayNumber(anchor), reversed };
}

function countWorkingBetween(startN, endN, weekend) {
  const perWeek = 7 - weekend.length;
  const total = endN - startN;
  const fullWeeks = Math.floor(total / 7);
  let count = fullWeeks * perWeek;
  for (let n = startN + fullWeeks * 7; n < endN; n += 1) {
    if (!weekend.includes(weekdayOfDayNumber(n))) count += 1;
  }
  return count;
}

/**
 * Working (non-weekend) days from `a` up to but not including `b`.
 * `weekend` lists the days off as day-of-week numbers; Saturday and Sunday by
 * default. Public holidays are not known and so not removed.
 */
export function countWeekdays(a, b, weekend = WEEKENDS['sat-sun']) {
  const na = toDayNumber(a);
  const nb = toDayNumber(b);
  return na <= nb ? countWorkingBetween(na, nb, weekend) : countWorkingBetween(nb, na, weekend);
}

/**
 * Everything the "between two dates" view shows. The count runs from the
 * earlier date (counted) to the later one (not counted, unless includeEnd).
 */
export function between(a, b, { includeEnd = false, weekend = WEEKENDS['sat-sun'] } = {}) {
  const reversed = compareDates(a, b) > 0;
  const from = reversed ? b : a;
  const to = reversed ? a : b;
  const startN = toDayNumber(from);
  const endN = toDayNumber(to) + (includeEnd ? 1 : 0);
  const days = endN - startN;
  const { years, months, days: restDays } = diffCalendar(from, fromDayNumber(endN));
  const workdays = countWorkingBetween(startN, endN, weekend);
  return {
    reversed,
    from,
    to,
    days,
    calendar: { years, months, days: restDays },
    weeks: Math.floor(days / 7),
    weekDays: days % 7,
    workdays,
    weekendDays: days - workdays,
    hours: days * 24,
    minutes: days * 1440,
  };
}

function shiftWorkingDays(startN, count, weekend) {
  const perWeek = 7 - weekend.length;
  if (count === 0 || perWeek <= 0) return startN;
  const off = (n) => weekend.includes(weekdayOfDayNumber(n));
  const step = count > 0 ? 1 : -1;
  let n = startN;
  // Starting on a day off: stand on the last working day behind us, so that
  // Saturday + 1 working day is Monday and Sunday − 1 working day is Friday.
  while (off(n)) n -= step;
  let left = Math.abs(count);
  const fullWeeks = Math.floor(left / perWeek);
  n += step * fullWeeks * 7;
  left -= fullWeeks * perWeek;
  while (left > 0) {
    n += step;
    if (!off(n)) left -= 1;
  }
  return n;
}

const AMOUNT_LIMIT = 1e9; // far beyond any real date, and keeps every sum an exact integer
const FIRST_DAY = toDayNumber({ y: MIN_YEAR, m: 1, d: 1 });
const LAST_DAY = toDayNumber({ y: MAX_YEAR, m: 12, d: 31 });

/** The first day of the Gregorian calendar: the day after Thursday 4 October 1582 (Julian). */
export const GREGORIAN_START = { y: 1582, m: 10, d: 15 };

/**
 * True for a date before the Gregorian calendar existed. Such a date is still
 * worked out with Gregorian rules run backwards (the proleptic calendar), so it
 * is not the date, or the weekday, that a document of the time would give.
 */
export function isBeforeGregorian(date) {
  return compareDates(date, GREGORIAN_START) < 0;
}

/**
 * A date plus (or, with negative amounts, minus) years, months, weeks and days.
 * Years and months are applied first, with month-end clamping, then weeks and
 * days. With `businessDays`, `days` counts working days only (weekends are
 * stepped over); years, months and weeks stay calendar amounts.
 * Returns { date, clamped, wantedDay } — `clamped` is true when the day of the
 * month did not exist in the target month and its last day was used instead —
 * or null when the result is outside the years 1–9999 or an amount is not a
 * whole number.
 */
export function addToDate(date, { years = 0, months = 0, weeks = 0, days = 0 } = {}, { businessDays = false, weekend = WEEKENDS['sat-sun'] } = {}) {
  for (const amount of [years, months, weeks, days]) {
    if (!Number.isInteger(amount) || Math.abs(amount) > AMOUNT_LIMIT) return null;
  }
  const shifted = addMonths(date, years * 12 + months);
  let n = toDayNumber(shifted.date) + weeks * 7;
  n = businessDays ? shiftWorkingDays(n, days, weekend) : n + days;
  if (n < FIRST_DAY || n > LAST_DAY) return null;
  return { date: fromDayNumber(n), clamped: shifted.clamped, wantedDay: date.d };
}

/** Facts about one date, relative to `today`. */
export function describeDate(date, today) {
  const leap = isLeapYear(date.y);
  const daysInYear = leap ? 366 : 365;
  const ordinal = dayOfYear(date);
  const { years, months, days } = diffCalendar(date, today);
  return {
    weekday: dayOfWeek(date),
    dayOfYear: ordinal,
    daysInYear,
    daysLeft: daysInYear - ordinal,
    leap,
    iso: isoWeek(date),
    fromToday: diffDays(today, date), // negative in the past
    span: { years, months, days },
  };
}

// ------------------------------------------------------------------ UI ----

const MODES = ['between', 'add', 'about'];
const AMOUNTS = ['years', 'months', 'weeks', 'days'];
const DASH = '—';

let uid = 0;

export default {
  mount(root, ctx) {
    const { t, tc, fmt, store } = ctx;
    let today = todayLocal();
    let quiet = true; // nothing is announced while the page is first drawn
    let mode = store.get('mode', 'between');
    if (!MODES.includes(mode)) mode = 'between';

    // ---- formatting ----
    const dateText = (date, options) => fmt.date(toUTCDate(date), { calendar: 'gregory', timeZone: 'UTC', ...options });
    const capitalize = (text) => {
      const [first = '', ...rest] = text;
      return first.toLocaleUpperCase(ctx.lang) + rest.join('');
    };
    const fullDate = (date) => capitalize(dateText(date, { dateStyle: 'full' }));
    const longDate = (date) => dateText(date, { dateStyle: 'long' });
    const shortDate = (date) => dateText(date, { weekday: 'short', year: 'numeric', month: 'short', day: 'numeric' });
    const weekdayName = (dow) => dateText(fromDayNumber(3 + dow), { weekday: 'long' }); // day 3 was a Sunday
    const unit = (n, name) => fmt.number(n, { style: 'unit', unit: name, unitDisplay: 'long' });
    // [[3, 'year'], [0, 'month'], [12, 'day']] -> "3 years, 12 days"
    const duration = (parts) => {
      const shown = parts.filter(([n]) => n !== 0);
      if (!shown.length) shown.push(parts[parts.length - 1]);
      return fmt.list(shown.map(([n, name]) => unit(n, name)), { type: 'unit', style: 'long' });
    };
    // "yesterday", "in 3 days". Hindi has one word for yesterday and tomorrow
    // (and one for two days either way), so where a language's word does not
    // tell the past from the future the days are counted out instead.
    const relativeDays = (n) => {
      const words = fmt.relative(n, 'day', { numeric: 'auto' });
      return n !== 0 && words === fmt.relative(-n, 'day', { numeric: 'auto' }) ? fmt.relative(n, 'day', { numeric: 'always' }) : words;
    };

    // ---- screen-reader summary, sent once typing pauses ----
    const live = h('p', { class: 'visually-hidden', role: 'status' });
    let sayTimer = 0;
    const say = (label, value) => {
      clearTimeout(sayTimer);
      sayTimer = setTimeout(() => clear(live).append(h('span', null, label), ' ', h('span', null, value)), 800);
    };
    const announce = (view, label, value) => {
      if (!quiet && view === mode) say(label, value);
    };
    // When the answer on screen goes back to "—", whatever was waiting to be
    // read out is out of date: drop it rather than announce it late.
    const silence = (view) => {
      if (view === mode) clearTimeout(sayTimer);
    };

    // ---- small builders ----
    const stored = (key, fallback, ok) => {
      const value = store.get(key, fallback);
      return ok(value) ? value : fallback;
    };
    const storedDate = (key) => {
      const value = store.get(key, null);
      if (value === '') return '';
      return typeof value === 'string' && parseISODate(value) ? value : formatISODate(today);
    };

    // A date box with a "Today" button and room for an error underneath.
    function dateField(labelText, value, key, onchange) {
      uid += 1;
      const id = `dc-date-${uid}`;
      const input = h('input', {
        type: 'date',
        class: 'input',
        id,
        min: '0001-01-01',
        max: '9999-12-31',
        style: { flex: '1 1 9rem', inlineSize: 'auto', minInlineSize: '0' },
      });
      input.value = value;
      const error = h('p', { class: 'field__hint error', id: `${id}-error`, hidden: true }, t('dateError'));
      // 30 February, or a day and month with no year, never reaches .value:
      // the browser reports it only as badInput. Nothing is said while it is
      // being typed; once the box is left like that, the error explains it.
      const unreadable = () => Boolean(input.validity && input.validity.badInput);
      const save = () => {
        // Only a real date (or an emptied box) is remembered, never stray text.
        // Firefox also fires input for a date that does not exist (value ''
        // with badInput): that box is not empty, so the last real date stays.
        if (!unreadable()) store.set(key, parseISODate(input.value) ? input.value.trim() : '');
        onchange();
      };
      input.addEventListener('input', save);
      input.addEventListener('change', save);
      let leftUnreadable = false;
      input.addEventListener('blur', () => {
        const now = unreadable();
        if (now === leftUnreadable) return;
        leftUnreadable = now;
        onchange();
        if (now && !quiet) say(labelText, t('dateError'));
      });
      // Emptying such a box one part at a time fires no input event (its value
      // was '' all along), so look again after each key: an empty box is fine.
      input.addEventListener('keyup', () => {
        if (leftUnreadable && !unreadable()) onchange();
      });
      const todayBtn = h(
        'button',
        {
          type: 'button',
          class: 'btn',
          'aria-describedby': `${id}-label`,
          onclick: () => {
            today = todayLocal();
            input.value = formatISODate(today);
            save();
          },
        },
        t('today'),
      );
      const wrap = h(
        'div',
        { class: 'field' },
        h('label', { class: 'field__label', for: id, id: `${id}-label` }, labelText),
        h('div', { style: { display: 'flex', flexWrap: 'wrap', gap: '0.5rem' } }, input, todayBtn),
        error,
      );
      return {
        wrap,
        input,
        // null while the box is empty or half filled in; an error only for a
        // complete entry that is not a date this tool covers.
        read() {
          const raw = input.value.trim();
          const date = parseISODate(raw);
          if (!unreadable()) leftUnreadable = false;
          const invalid = (raw !== '' && !date) || leftUnreadable;
          error.hidden = !invalid;
          if (invalid) {
            input.setAttribute('aria-invalid', 'true');
            input.setAttribute('aria-describedby', error.id);
          } else {
            input.removeAttribute('aria-invalid');
            input.removeAttribute('aria-describedby');
          }
          return date;
        },
      };
    }

    function checkbox(labelText, checked, onchange) {
      const input = h('input', { type: 'checkbox', checked });
      input.addEventListener('change', () => onchange(input.checked));
      return { wrap: h('label', { class: 'check' }, input, h('span', null, labelText)), input };
    }

    // Label and value rows: [[key, label], …] -> a list with a cell per key.
    // A shared .table cannot do this on a phone: German and Hindi labels beside
    // million-digit figures push it sideways. Each row is its own little grid
    // instead — label and value side by side where there is room, stacked
    // where there is not — drawn with the site's tokens to match .table.
    function factList(rows) {
      const cells = {};
      const heads = {};
      const el = h(
        'dl',
        { dataset: { facts: '' }, style: { background: 'var(--surface)', border: '1px solid var(--line)', borderRadius: 'var(--radius)' } },
        rows.map(([key, label], index) => {
          heads[key] = h('dt', { class: 'label', style: { color: 'var(--ink-soft)' } }, label);
          cells[key] = h('dd', { dataset: { out: key }, style: { fontVariantNumeric: 'tabular-nums', minInlineSize: '0' } });
          return h(
            'div',
            {
              dataset: { row: key },
              style: {
                display: 'grid',
                gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 9rem), 1fr))',
                gap: '0.125rem 1rem',
                alignItems: 'baseline',
                padding: '0.625rem 0.875rem',
                borderBlockStart: index ? '1px solid var(--line)' : '0',
              },
            },
            heads[key],
            cells[key],
          );
        }),
      );
      return { el, cells, heads };
    }

    // Each view starts with a heading only screen readers meet, so the form can
    // be reached by jumping from heading to heading. Sighted people already see
    // the same words on the selected tab just above.
    const viewHeading = (text) => h('h2', { class: 'visually-hidden' }, text);

    // Shown whenever a date from before the Gregorian calendar is involved.
    const oldCalendarNote = () => h('p', { class: 'note', dataset: { out: 'oldCalendar' }, hidden: true }, t('noteOldCalendar', { date: longDate(GREGORIAN_START) }));

    function resultBlock() {
      const label = h('p', { class: 'result__label', dataset: { out: 'label' } });
      // An inline box: when a long written-out date wraps, the marker stroke
      // then runs under each line of text instead of under the block.
      // Korean wraps between words here, not in the middle of "금요일".
      const value = h('span', { class: 'result__value', dataset: { out: 'value' }, style: { display: 'inline', wordBreak: ctx.lang === 'ko' ? 'keep-all' : 'normal' } });
      return { el: h('div', { class: 'result' }, label, h('p', null, value)), label, value };
    }

    // ---- the weekend choice, shared by two views ----
    let weekendKey = stored('weekend', 'sat-sun', (v) => Object.prototype.hasOwnProperty.call(WEEKENDS, v));
    const weekendSelects = [];
    const weekendOptions = [
      { value: 'sat-sun', label: capitalize(fmt.list([weekdayName(6), weekdayName(0)])) },
      { value: 'fri-sat', label: capitalize(fmt.list([weekdayName(5), weekdayName(6)])) },
      { value: 'sun', label: capitalize(weekdayName(0)) },
    ];
    function weekendField() {
      const el = select(weekendOptions, {
        value: weekendKey,
        onchange: (value) => {
          weekendKey = value;
          store.set('weekend', value);
          for (const other of weekendSelects) other.value = value;
          updateAll();
        },
      });
      weekendSelects.push(el);
      return field(t('weekend'), el, { hint: t('weekendHint') });
    }

    // ------------------------------------------------ between two dates ----
    const betweenView = (() => {
      const start = dateField(t('startDate'), storedDate('start'), 'start', () => update());
      // The end date starts empty: the first question is usually "how long until …".
      const end = dateField(t('endDate'), stored('end', '', (v) => v === '' || (typeof v === 'string' && Boolean(parseISODate(v)))), 'end', () => update());
      const include = checkbox(t('includeEnd'), store.get('includeEnd', false) === true, (checked) => {
        store.set('includeEnd', checked);
        update();
      });
      const swapBtn = h(
        'button',
        {
          type: 'button',
          class: 'btn btn--quiet',
          onclick: () => {
            [start.input.value, end.input.value] = [end.input.value, start.input.value];
            store.set('start', start.input.value);
            store.set('end', end.input.value);
            update();
          },
        },
        t('swapDates'),
      );

      const result = resultBlock();
      const reversedNote = h('p', { class: 'note', dataset: { out: 'reversed' }, hidden: true }, t('reversedNote'));
      const facts = factList([
        ['calendar', t('rowCalendar')],
        ['weeks', t('rowWeeks')],
        ['workdays', t('rowWorkdays')],
        ['weekendDays', t('rowWeekendDays')],
        ['hours', t('rowHours')],
        ['minutes', t('rowMinutes')],
      ]);
      const countNote = h('p', { class: 'note' });
      const oldNote = oldCalendarNote();
      const notes = h('div', { class: 'stack stack--tight' }, countNote, h('p', { class: 'note' }, t('noteMonths')), h('p', { class: 'note' }, t('noteHolidays')), oldNote);

      function update() {
        const a = start.read();
        const b = end.read();
        const ready = Boolean(a && b);
        facts.el.hidden = !ready;
        notes.hidden = !ready;
        swapBtn.disabled = start.input.value === '' && end.input.value === '';
        if (!ready) {
          result.label.textContent = t('betweenEmpty');
          result.value.textContent = DASH;
          reversedNote.hidden = true;
          silence('between');
          return;
        }
        const r = between(a, b, { includeEnd: include.input.checked, weekend: WEEKENDS[weekendKey] });
        result.label.textContent = t(include.input.checked ? 'rangeLabelInclusive' : 'rangeLabel', { start: shortDate(r.from), end: shortDate(r.to) });
        result.value.textContent = unit(r.days, 'day');
        reversedNote.hidden = !r.reversed;
        facts.cells.calendar.textContent = duration([
          [r.calendar.years, 'year'],
          [r.calendar.months, 'month'],
          [r.calendar.days, 'day'],
        ]);
        facts.cells.weeks.textContent = duration([
          [r.weeks, 'week'],
          [r.weekDays, 'day'],
        ]);
        facts.cells.workdays.textContent = fmt.number(r.workdays);
        facts.cells.weekendDays.textContent = fmt.number(r.weekendDays);
        facts.cells.hours.textContent = fmt.number(r.hours);
        facts.cells.minutes.textContent = fmt.number(r.minutes);
        countNote.textContent = t(include.input.checked ? 'noteCountInclusive' : 'noteCountExclusive');
        oldNote.hidden = !isBeforeGregorian(r.from);
        announce('between', result.label.textContent, result.value.textContent);
      }

      const el = h(
        'div',
        { class: 'tool-grid', dataset: { view: 'between' } },
        h(
          'div',
          { class: 'panel stack' },
          viewHeading(t('modeBetween')),
          h('div', { class: 'row', style: { alignItems: 'flex-start' } }, start.wrap, end.wrap),
          h('div', { class: 'btn-row' }, swapBtn),
          include.wrap,
          weekendField(),
        ),
        h('div', { class: 'panel stack' }, result.el, reversedNote, facts.el, notes),
      );
      return { el, update };
    })();

    // -------------------------------------------------- add or subtract ----
    const addView = (() => {
      const base = dateField(t('date'), storedDate('addDate'), 'addDate', () => update());
      let op = stored('op', 'add', (v) => v === 'add' || v === 'subtract');
      const opChoice = segmented(
        t('operation'),
        [
          { value: 'add', label: t('opAdd') },
          { value: 'subtract', label: t('opSubtract') },
        ],
        {
          value: op,
          onchange: (value) => {
            op = value;
            store.set('op', value);
            update();
          },
        },
      );

      uid += 1;
      const amountError = h('p', { class: 'field__hint error', id: `dc-amount-error-${uid}`, hidden: true }, t('wholeNumberError'));
      const inputs = {};
      const amountFields = AMOUNTS.map((key) => {
        // The whole number is remembered, not the text: "1.000" is a thousand
        // in German and one in English, and what is pasted here by mistake
        // should not be kept at all.
        const saved = store.get(key, null);
        inputs[key] = numberInput({
          value: Number.isInteger(saved) && Math.abs(saved) <= AMOUNT_LIMIT ? String(saved) : '',
          allowNegative: false,
          inputmode: 'numeric',
          placeholder: '0',
          maxlength: '12',
          oninput: (n) => {
            if (Number.isInteger(n) && Math.abs(n) <= AMOUNT_LIMIT) store.set(key, n);
            else store.remove(key);
            update();
          },
        });
        return field(t(key), inputs[key]);
      });

      const weekendWrap = weekendField();
      const business = checkbox(t('businessDays'), store.get('business', false) === true, (checked) => {
        store.set('business', checked);
        update();
      });
      const resetBtn = h(
        'button',
        {
          type: 'button',
          class: 'btn',
          onclick: () => {
            for (const key of AMOUNTS) {
              inputs[key].value = '';
              store.remove(key);
            }
            update();
            inputs.years.focus();
          },
        },
        tc('reset'),
      );

      const result = resultBlock();
      const problem = h('p', { class: 'error', dataset: { out: 'problem' }, hidden: true }, t('rangeError'));
      const copyRow = h('div', { class: 'btn-row' }, copyButton(() => result.value.textContent, { label: t('copyDate') }));
      const isoCode = h('span', { class: 'mono ltr', dataset: { out: 'isoCode' }, style: { whiteSpace: 'nowrap' } });
      const facts = factList([
        ['iso', t('rowIso')],
        ['distance', t('rowDistance')],
      ]);
      facts.cells.iso.append(h('div', { class: 'row row--center', style: { flexWrap: 'nowrap', gap: '0.25rem' } }, isoCode, copyButton(() => isoCode.textContent, { label: t('copyIso'), compact: true })));
      const clampHint = h('p', { class: 'note', dataset: { out: 'clamp' }, hidden: true });
      const orderNote = h('p', { class: 'note', hidden: true }, t('orderNote'));
      const businessNote = h('p', { class: 'note', hidden: true }, t('businessNote'));
      const oldNote = oldCalendarNote();

      // '' counts as 0; anything that is not a whole number is an error.
      // Returns { amounts } or, when a box needs fixing, { firstBad: its key }.
      function readAmounts() {
        const amounts = {};
        let firstBad = null;
        for (const key of AMOUNTS) {
          const input = inputs[key];
          const empty = input.value.trim() === '';
          const n = empty ? 0 : readNumber(input);
          const bad = !Number.isFinite(n) || !Number.isInteger(n);
          if (bad) {
            firstBad = firstBad || key;
            input.setAttribute('aria-invalid', 'true');
            input.setAttribute('aria-describedby', amountError.id);
          } else {
            input.removeAttribute('aria-invalid');
            input.removeAttribute('aria-describedby');
            amounts[key] = (op === 'subtract' ? -n : n) + 0; // + 0 turns −0 into 0
          }
        }
        amountError.hidden = !firstBad;
        return firstBad ? { firstBad } : { amounts };
      }

      function showNothing(label) {
        result.label.textContent = label;
        result.value.textContent = DASH;
        copyRow.hidden = true;
        facts.el.hidden = true;
        clampHint.hidden = true;
        orderNote.hidden = true;
        businessNote.hidden = true;
        oldNote.hidden = true;
      }

      function update() {
        const date = base.read();
        const { amounts, firstBad } = readAmounts();
        const onlyWorkdays = business.input.checked;
        weekendWrap.hidden = !onlyWorkdays;
        resetBtn.disabled = AMOUNTS.every((key) => inputs[key].value === '');
        problem.hidden = true;
        if (!date || !amounts) {
          showNothing(date ? t('resultDate') : t('addEmpty'));
          // The answer has gone: say which box is the reason.
          if (firstBad) announce('add', t(firstBad), t('wholeNumberError'));
          else silence('add');
          return;
        }
        const r = addToDate(date, amounts, { businessDays: onlyWorkdays, weekend: WEEKENDS[weekendKey] });
        if (!r) {
          showNothing(t('resultDate'));
          problem.hidden = false;
          announce('add', t('resultDate'), t('rangeError'));
          return;
        }
        result.label.textContent = t('resultDate');
        result.value.textContent = fullDate(r.date);
        copyRow.hidden = false;
        facts.el.hidden = false;
        isoCode.textContent = formatISODate(r.date);
        facts.cells.distance.textContent = unit(Math.abs(diffDays(date, r.date)), 'day');
        clampHint.hidden = !r.clamped;
        if (r.clamped) clampHint.textContent = t('clampHint', { day: fmt.number(r.wantedDay) });
        orderNote.hidden = !((amounts.years || amounts.months) && (amounts.weeks || amounts.days));
        businessNote.hidden = !(onlyWorkdays && amounts.days);
        oldNote.hidden = !(isBeforeGregorian(date) || isBeforeGregorian(r.date));
        announce('add', result.label.textContent, result.value.textContent);
      }

      const el = h(
        'div',
        { class: 'tool-grid', dataset: { view: 'add' } },
        h(
          'div',
          { class: 'panel stack' },
          viewHeading(t('modeAdd')),
          base.wrap,
          opChoice,
          h('div', { class: 'stack stack--tight' }, h('div', { style: { display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(6.5rem, 1fr))', gap: '0.75rem', alignItems: 'end' } }, amountFields), amountError),
          business.wrap,
          weekendWrap,
          h('div', { class: 'btn-row' }, resetBtn),
        ),
        h('div', { class: 'panel stack' }, result.el, problem, copyRow, facts.el, h('div', { class: 'stack stack--tight' }, clampHint, businessNote, orderNote, oldNote)),
      );
      return { el, update };
    })();

    // ------------------------------------------------------ about a date ----
    const aboutView = (() => {
      const picked = dateField(t('date'), storedDate('aboutDate'), 'aboutDate', () => update());
      const result = resultBlock();

      const statCells = {};
      const statLabels = {};
      const stats = h(
        'dl',
        // Four short figures: two by two on a phone, one row on a wide screen.
        { class: 'stats', style: { gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 7rem), 1fr))' } },
        [
          ['dayOfYear', t('dayOfYear')],
          ['isoWeek', ''],
          ['daysLeft', t('daysLeft')],
          ['leap', t('leapYear')],
        ].map(([key, label]) => {
          statLabels[key] = h('dt', null, label);
          statCells[key] = h('dd', { dataset: { out: key } });
          return h('div', { class: 'stat' }, statLabels[key], statCells[key]);
        }),
      );
      const facts = factList([
        ['relative', t('rowRelative')],
        ['span', t('rowSince')],
      ]);
      const spanRow = facts.cells.span.parentNode;
      const oldNote = oldCalendarNote();
      const notes = h('div', { class: 'stack stack--tight' }, h('p', { class: 'note' }, t('aboutNote')), oldNote);

      function update() {
        const date = picked.read();
        stats.hidden = !date;
        facts.el.hidden = !date;
        notes.hidden = !date;
        if (!date) {
          result.label.textContent = t('aboutEmpty');
          result.value.textContent = DASH;
          silence('about');
          return;
        }
        const info = describeDate(date, today);
        result.label.textContent = longDate(date);
        result.value.textContent = capitalize(weekdayName(info.weekday));
        statCells.dayOfYear.textContent = fmt.number(info.dayOfYear);
        statLabels.isoWeek.textContent = t('isoWeek', { year: String(info.iso.year) });
        statCells.isoWeek.textContent = fmt.number(info.iso.week);
        statCells.daysLeft.textContent = fmt.number(info.daysLeft);
        statCells.leap.textContent = t(info.leap ? 'yes' : 'no');
        facts.cells.relative.textContent = relativeDays(info.fromToday);
        spanRow.hidden = info.fromToday === 0;
        facts.heads.span.textContent = t(info.fromToday > 0 ? 'rowUntil' : 'rowSince');
        facts.cells.span.textContent = duration([
          [info.span.years, 'year'],
          [info.span.months, 'month'],
          [info.span.days, 'day'],
        ]);
        oldNote.hidden = !isBeforeGregorian(date);
        announce('about', result.label.textContent, result.value.textContent);
      }

      const el = h(
        'div',
        { class: 'tool-grid', dataset: { view: 'about' } },
        h('div', { class: 'panel stack' }, viewHeading(t('modeAbout')), picked.wrap),
        h('div', { class: 'panel stack' }, result.el, stats, facts.el, notes),
      );
      return { el, update };
    })();

    // ------------------------------------------------------------ shell ----
    const views = { between: betweenView, add: addView, about: aboutView };

    function updateAll() {
      for (const view of Object.values(views)) view.update();
    }
    function showMode() {
      for (const [key, view] of Object.entries(views)) view.el.hidden = key !== mode;
    }

    const modeChoice = segmented(
      t('mode'),
      [
        { value: 'between', label: t('modeBetween') },
        { value: 'add', label: t('modeAdd') },
        { value: 'about', label: t('modeAbout') },
      ],
      {
        value: mode,
        onchange: (value) => {
          mode = value;
          store.set('mode', value);
          showMode();
          views[mode].update();
        },
      },
    );

    root.append(h('div', { class: 'stack' }, modeChoice, betweenView.el, addView.el, aboutView.el, live));
    updateAll();
    showMode();
    quiet = false;

    // "Today" moves on at midnight even if the page is left open.
    const checkDay = () => {
      const now = todayLocal();
      if (compareDates(now, today) === 0) return;
      today = now;
      quiet = true;
      updateAll();
      quiet = false;
    };
    const timer = setInterval(checkDay, 30000);
    document.addEventListener('visibilitychange', checkDay);

    return () => {
      clearInterval(timer);
      clearTimeout(sayTimer);
      document.removeEventListener('visibilitychange', checkDay);
    };
  },
};

// Text counter: characters, words, sentences, lines, bytes and reading time.
// Counting uses Intl.Segmenter so emoji, Japanese, Chinese, Thai and other
// scripts without spaces are counted the way a reader would count them.

import { h, field, debounce } from '../../assets/js/ui.js';

const hasSegmenter = typeof Intl !== 'undefined' && typeof Intl.Segmenter === 'function';

function countGraphemes(text, locale) {
  if (!hasSegmenter) return Array.from(text).length;
  let n = 0;
  for (const _ of new Intl.Segmenter(locale, { granularity: 'grapheme' }).segment(text)) n += 1;
  return n;
}

function countWords(text, locale) {
  if (!hasSegmenter) return (text.trim().match(/\S+/g) || []).length;
  let n = 0;
  for (const part of new Intl.Segmenter(locale, { granularity: 'word' }).segment(text)) {
    if (part.isWordLike) n += 1;
  }
  return n;
}

function countSentences(text, locale) {
  if (!text.trim()) return 0;
  if (!hasSegmenter) return (text.match(/[^.!?。！？]+[.!?。！？]*/g) || []).filter((s) => s.trim()).length;
  let n = 0;
  for (const part of new Intl.Segmenter(locale, { granularity: 'sentence' }).segment(text)) {
    if (part.segment.trim()) n += 1;
  }
  return n;
}

// Languages read by character rather than by word.
const CHAR_PACED = new Set(['ja', 'zh', 'ko']);

export function analyze(text, locale = 'en', lang = 'en') {
  const characters = countGraphemes(text, locale);
  const noSpaces = countGraphemes(text.replace(/\s/gu, ''), locale);
  const words = countWords(text, locale);
  const sentences = countSentences(text, locale);
  const lines = text === '' ? 0 : text.split(/\r\n|\r|\n/).length;
  const paragraphs = text.split(/(?:\r\n|\r|\n)\s*(?:\r\n|\r|\n)/).filter((p) => p.trim()).length;
  const bytes = new TextEncoder().encode(text).length;
  const minutes = CHAR_PACED.has(lang) ? noSpaces / 500 : words / 200;
  return { characters, noSpaces, words, sentences, lines, paragraphs, bytes, seconds: Math.round(minutes * 60) };
}

function formatDuration(seconds, fmt) {
  if (seconds < 60) return fmt.number(seconds, { style: 'unit', unit: 'second', unitDisplay: 'long' });
  const m = Math.floor(seconds / 60);
  const s = seconds % 60;
  const parts = [fmt.number(m, { style: 'unit', unit: 'minute', unitDisplay: 'long' })];
  if (s && m < 10) parts.push(fmt.number(s, { style: 'unit', unit: 'second', unitDisplay: 'long' }));
  return parts.join(' ');
}

export default {
  mount(root, ctx) {
    const { t, tc, fmt } = ctx;

    const textarea = h('textarea', {
      class: 'textarea',
      rows: '10',
      placeholder: t('placeholder'),
      spellcheck: 'false',
      dir: 'auto',
    });

    const rows = [
      ['characters', t('characters')],
      ['noSpaces', t('charactersNoSpaces')],
      ['words', t('words')],
      ['sentences', t('sentences')],
      ['lines', t('lines')],
      ['paragraphs', t('paragraphs')],
      ['bytes', t('bytes')],
      ['seconds', t('readingTime')],
    ];
    const cells = {};
    const stats = h(
      'dl',
      { class: 'stats', 'aria-live': 'off' },
      rows.map(([key, label]) => {
        cells[key] = h('dd', { dataset: { stat: key } }, '0');
        return h('div', { class: 'stat' }, h('dt', null, label), cells[key]);
      }),
    );

    // Screen readers get one short summary after typing pauses, not eight
    // separate announcements on every keystroke.
    const summary = h('p', { class: 'visually-hidden', role: 'status' });

    function update() {
      const a = analyze(textarea.value, ctx.locale, ctx.lang);
      for (const [key] of rows) {
        cells[key].textContent = key === 'seconds' ? formatDuration(a.seconds, fmt) : fmt.number(a[key]);
      }
      clearBtn.disabled = textarea.value === '';
      return a;
    }
    const announce = debounce(() => {
      const a = analyze(textarea.value, ctx.locale, ctx.lang);
      summary.textContent = `${t('characters')}: ${fmt.number(a.characters)}. ${t('words')}: ${fmt.number(a.words)}.`;
    }, 800);

    const clearBtn = h(
      'button',
      {
        type: 'button',
        class: 'btn',
        onclick: () => {
          textarea.value = '';
          update();
          announce();
          textarea.focus();
        },
      },
      tc('clear'),
    );

    textarea.addEventListener('input', () => {
      update();
      announce();
    });

    root.append(
      h(
        'div',
        { class: 'stack' },
        h('div', { class: 'panel stack' }, field(t('inputLabel'), textarea, { hint: t('privacyHint') }), h('div', { class: 'btn-row' }, clearBtn)),
        stats,
        summary,
      ),
    );
    update();
  },
};

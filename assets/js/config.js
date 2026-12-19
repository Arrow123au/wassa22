// Site-wide constants. Everything here is safe to import from any module.

export const SITE_NAME = 'Benri';

// The ten interface languages. `locale` is what we hand to Intl.* — Arabic is
// pinned to Latin digits so results match what people type into number fields
// and can be pasted into other apps.
export const LANGS = [
  { code: 'en', locale: 'en', dir: 'ltr', name: 'English' },
  { code: 'ja', locale: 'ja', dir: 'ltr', name: '日本語' },
  { code: 'zh', locale: 'zh-Hans', dir: 'ltr', name: '简体中文' },
  { code: 'es', locale: 'es', dir: 'ltr', name: 'Español' },
  { code: 'fr', locale: 'fr', dir: 'ltr', name: 'Français' },
  { code: 'de', locale: 'de', dir: 'ltr', name: 'Deutsch' },
  { code: 'pt', locale: 'pt', dir: 'ltr', name: 'Português' },
  { code: 'ko', locale: 'ko', dir: 'ltr', name: '한국어' },
  { code: 'ar', locale: 'ar-u-nu-latn', dir: 'rtl', name: 'العربية' },
  { code: 'hi', locale: 'hi-u-nu-latn', dir: 'ltr', name: 'हिन्दी' },
];

export const DEFAULT_LANG = 'en';

// Order here is the order of the tray on the home screen.
export const TOOL_IDS = [
  'unit-converter',
  'world-clock',
  'qr-code',
  'password-generator',
  'text-counter',
  'date-calculator',
  'percentage-calculator',
  'color-converter',
  'encoder',
  'timer',
];

// Checks every strings table: all ten languages present, the same keys in
// each, the same {placeholders}, and no empty values. Run: npm run check:strings
import { readdir } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const LANGS = ['en', 'ja', 'zh', 'es', 'fr', 'de', 'pt', 'ko', 'ar', 'hi'];
const REQUIRED_TOOL_KEYS = ['name', 'description', 'keywords'];

const placeholders = (s) => (String(s).match(/\{\w+\}/g) || []).sort().join(',');

export async function checkStrings() {
  const problems = [];
  const files = [['locales/core.js', false]];
  for (const id of (await readdir(path.join(ROOT, 'tools'), { withFileTypes: true })).filter((d) => d.isDirectory()).map((d) => d.name).sort()) {
    files.push([`tools/${id}/strings.js`, true]);
  }
  for (const [rel, isTool] of files) {
    const table = (await import(pathToFileURL(path.join(ROOT, rel)).href)).default;
    const en = table.en || {};
    const keys = Object.keys(en);
    if (isTool) for (const k of REQUIRED_TOOL_KEYS) if (!(k in en)) problems.push(`${rel}: en is missing required key "${k}"`);
    for (const lang of LANGS) {
      const dict = table[lang];
      if (!dict) {
        problems.push(`${rel}: language "${lang}" is missing`);
        continue;
      }
      for (const k of keys) {
        if (!(k in dict)) problems.push(`${rel}: ${lang} is missing "${k}"`);
        else if (typeof dict[k] !== 'string' || (!dict[k].trim() && k !== 'keywords')) problems.push(`${rel}: ${lang}."${k}" is empty`);
        else if (placeholders(dict[k]) !== placeholders(en[k])) problems.push(`${rel}: ${lang}."${k}" placeholders differ from en (${placeholders(en[k]) || 'none'})`);
      }
      for (const k of Object.keys(dict)) if (!(k in en)) problems.push(`${rel}: ${lang} has extra key "${k}" not in en`);
    }
  }
  return problems;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const problems = await checkStrings();
  if (problems.length) {
    console.error(problems.join('\n'));
    console.error(`\n${problems.length} problem(s).`);
    process.exit(1);
  }
  console.log('All strings tables are complete.');
}

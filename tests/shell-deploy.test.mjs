// A dry run of the deploy: the build and check steps of
// .github/workflows/pages.yml run on a copy of the repository, and the folder
// they make is served and used the way a visitor would: first visit, offline,
// a new version, a bad deploy.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync, spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';
import { startServer } from './serve.mjs';
import { TOOL_IDS } from '../assets/js/config.js';

const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const canRun = process.platform === 'linux' && spawnSync('bash', ['-c', 'command -v node'], { stdio: 'ignore' }).status === 0;

/** The `run:` script of each named step in the workflow. */
function workflowSteps() {
  const lines = fs.readFileSync(path.join(REPO, '.github/workflows/pages.yml'), 'utf8').split('\n');
  const steps = new Map();
  for (let i = 0; i < lines.length; i += 1) {
    const name = /^\s*- name: (.+)$/.exec(lines[i]);
    if (!name) continue;
    const run = /^(\s*)run: (.*)$/.exec(lines[i + 1] || '');
    if (!run) continue;
    if (run[2] !== '|') {
      steps.set(name[1], run[2]);
      continue;
    }
    const body = [];
    for (let j = i + 2; j < lines.length && (lines[j].startsWith(`${run[1]}  `) || !lines[j].trim()); j += 1) body.push(lines[j].slice(run[1].length + 2));
    steps.set(name[1], body.join('\n'));
  }
  return steps;
}

/** A copy of the repository as a checkout would have it. */
function checkout() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'benri-deploy-'));
  const skip = new Set(['.git', '.claude', 'node_modules', 'test-results', '_site']);
  fs.cpSync(REPO, dir, { recursive: true, filter: (src) => !path.relative(REPO, src).split(path.sep).some((part) => skip.has(part)) });
  return dir;
}

// What actions/configure-pages gives as steps.pages.outputs.base_url.
const BASE_URL = 'https://example.github.io/benri';

/** Runs the workflow's step that builds _site, as the runner would (bash -e -o pipefail). */
function buildFor(dir, { baseUrl = BASE_URL } = {}) {
  fs.rmSync(path.join(dir, '_site'), { recursive: true, force: true });
  const steps = workflowSteps();
  const wanted = [...steps.keys()].filter((name) => /^Build the site/.test(name));
  assert.equal(wanted.length, 1, `expected the build step in pages.yml, found: ${[...steps.keys()].join(' / ')}`);
  const env = { ...process.env, BASE_URL: baseUrl };
  const out = execFileSync('bash', ['--noprofile', '--norc', '-eo', 'pipefail', '-c', steps.get(wanted[0])], { cwd: dir, env, encoding: 'utf8', stdio: 'pipe' });
  return /Version (\w+)/.exec(out)?.[1];
}

function filesUnder(dir) {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? filesUnder(path.join(dir, e.name)).map((f) => `${e.name}/${f}`) : [e.name]));
}

test('the deploy publishes exactly the site, with a version, and checks itself', { skip: !canRun && 'needs bash and node' }, () => {
  const build = buildFor;
  const dir = checkout();
  try {
    const version = build(dir);
    assert.match(version, /^[0-9a-f]{16}$/);
    const site = path.join(dir, '_site');
    const files = filesUnder(site);
    for (const f of ['index.html', 'sw.js', 'manifest.webmanifest', 'robots.txt', 'assets/js/app.js', 'locales/core.js', 'tools/qr-code/vendor/LICENSE', '404.html', 'sitemap.xml', 'ja/index.html', 'ja/timer/index.html', 'ar/qr-code/index.html']) {
      assert.ok(files.includes(f), `${f} is not published`);
    }
    const privateOrUnused = files.filter((f) => /^(tests|docs|\.github|\.git|node_modules)\/|^(README\.md|package\.json|\.gitignore)$/.test(f));
    assert.deepEqual(privateOrUnused, []);
    assert.match(fs.readFileSync(path.join(site, 'sw.js'), 'utf8'), new RegExp(`^const VERSION = '${version}';$`, 'm'));
    // Search engines and link previews get full addresses, and the page has
    // real addresses (tests/site.test.mjs checks every page); the rest of it
    // is as in the repository.
    const page = fs.readFileSync(path.join(site, 'index.html'), 'utf8');
    assert.match(page, /<html lang="en" dir="ltr" data-routing="path">/);
    assert.match(page, /<base href="https:\/\/example\.github\.io\/benri\/" \/>/);
    assert.match(page, /<link rel="canonical" href="https:\/\/example\.github\.io\/benri\/" \/>/);
    assert.match(page, /<link rel="alternate" hreflang="x-default" href="https:\/\/example\.github\.io\/benri\/" \/>/);
    assert.match(page, /hreflang="ar" href="https:\/\/example\.github\.io\/benri\/ar\/"/);
    assert.match(page, /property="og:image" content="https:\/\/example\.github\.io\/benri\/assets\/icons\/icon-512\.png"/);
    assert.ok(fs.existsSync(path.join(site, 'assets/icons/icon-512.png')));
    assert.doesNotMatch(page, /="\.\//);
    const original = fs.readFileSync(path.join(REPO, 'index.html'), 'utf8');
    // The body too, but for the links added to its <noscript> (one to each language).
    const body = (html) => html.slice(html.indexOf('<body>')).replace(/\n[ \t]*<ul class="home-intro__text">\n(?:[ \t]*<li><a href="[^"]*"[^>]*>[^<]*<\/a><\/li>\n)+[ \t]*<\/ul>/, '');
    assert.equal(body(page), body(original));
    assert.equal((page.match(/<li><a href="https:\/\/example\.github\.io\/benri\/[a-z]{2}\/"/g) || []).length, 10);
    for (const line of original.split('\n').filter((l) => /<script|rel="(stylesheet|modulepreload|manifest|icon|apple-touch-icon)"|<meta (charset|name="viewport"|name="referrer")|http-equiv|content="default-src/.test(l))) {
      assert.ok(page.includes(line), `published index.html lost: ${line.trim()}`);
    }
    // Without an address from Pages the deploy stops instead of publishing "./".
    assert.throws(() => build(dir, { baseUrl: '' }));
    assert.equal(build(dir), version);
    // The workflow's own check passes on what was built...
    const check = workflowSteps().get('Check the built site before publishing it');
    assert.ok(check, 'pages.yml has no check step');
    assert.match(check, /SITE_DIR=_site node --test tests\/sw\.test\.mjs/);
    assert.match(check, /tests\/site\.test\.mjs/);
    // Run as on the runner: not as a child of this test run (NODE_TEST_CONTEXT
    // would make the inner `node --test` report to us and exit 0).
    const env = { ...process.env, BASE_URL };
    delete env.NODE_TEST_CONTEXT;
    const runCheck = () => execFileSync('bash', ['-eo', 'pipefail', '-c', check], { cwd: dir, env, encoding: 'utf8', stdio: 'pipe' });
    runCheck();
    // ...and the same content gives the same version; a change gives a new one.
    assert.equal(build(dir), version);
    fs.appendFileSync(path.join(dir, 'tools/timer/tool.css'), '\n/* changed */\n');
    assert.notEqual(build(dir), version);
    // A file the site needs that is missing, or one it would publish without
    // using, stops the deploy.
    fs.rmSync(path.join(dir, 'tools/timer/tool.css'));
    assert.throws(() => {
      build(dir);
      runCheck();
    });
    fs.writeFileSync(path.join(dir, 'tools/timer/tool.css'), '');
    fs.writeFileSync(path.join(dir, 'tools/timer/notes.txt'), 'draft');
    build(dir);
    assert.throws(runCheck);
    // A top-level file the copy step names but the repository lacks.
    fs.rmSync(path.join(dir, 'tools/timer/notes.txt'));
    fs.rmSync(path.join(dir, 'robots.txt'));
    assert.throws(() => build(dir));
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

/** The browser engine the tests run in (BENRI_BROWSER, as in helpers.mjs). */
function engine() {
  const name = process.env.BENRI_BROWSER || 'chromium';
  const require = createRequire(import.meta.url);
  try {
    return require('playwright')[name];
  } catch {
    const extra = (process.env.NODE_PATH || '').split(':').filter(Boolean);
    return require(require.resolve('playwright', { paths: [...extra, '/opt/node-tools/node_modules'] }))[name];
  }
}

test('a returning visitor gets a new version whole, never half, and a bad deploy changes nothing', { skip: !canRun && 'needs bash' }, async () => {
  const dir = checkout();
  const missing = new Set();
  const server = await startServer(0, { root: path.join(dir, '_site'), missing });
  // A browser that will not start must not leave the server running (the test
  // file would then never end).
  const browser = await engine()
    .launch()
    .catch(async (error) => {
      await server.close();
      fs.rmSync(dir, { recursive: true, force: true });
      throw error;
    });
  // Built for the address it is served at, as on GitHub Pages.
  const build = (d) => buildFor(d, { baseUrl: server.url.replace(/\/$/, '') });
  try {
    const v1 = build(dir);
    const context = await browser.newContext({ locale: 'en-US' });
    const page = await context.newPage();
    const errors = [];
    page.on('pageerror', (e) => errors.push(e.message));
    const marker = () => page.evaluate(async () => (await (await fetch('assets/js/app.js')).text()).includes('/* version two */'));
    const cacheNames = () => page.evaluate(() => caches.keys());

    // First visit: the page registers the worker (the site does so on https;
    // this server is plain http), which saves the whole site.
    await page.goto(`${server.url}#/`);
    await page.waitForSelector('#tool-tray a');
    await page.evaluate(async () => {
      await navigator.serviceWorker.register('./sw.js');
      await navigator.serviceWorker.ready;
    });
    await page.reload();
    await page.waitForFunction(() => navigator.serviceWorker.controller !== null);
    assert.deepEqual(await cacheNames(), [`benri-${v1}`]);

    // A query string is passed to the network and never stored.
    const stored = () => page.evaluate(async () => (await (await caches.open((await caches.keys())[0])).keys()).length);
    const before = await stored();
    assert.equal(await page.evaluate(() => fetch('assets/js/ui.js?cachebust=1').then((r) => r.status)), 200);
    assert.equal(await page.evaluate(() => fetch('no-such-file.js').then((r) => r.status)), 404);
    assert.equal(await stored(), before);

    // A new version is published. The open page keeps the old one, whole:
    // even a file it has not loaded yet comes from the old version.
    fs.appendFileSync(path.join(dir, 'assets/js/app.js'), '\n/* version two */\n');
    fs.appendFileSync(path.join(dir, 'tools/text-counter/tool.js'), '\n/* version two */\n');
    const v2 = build(dir);
    assert.notEqual(v2, v1);
    await page.evaluate(async () => {
      const reg = await navigator.serviceWorker.getRegistration();
      await reg.update();
      const worker = reg.installing || reg.waiting;
      if (worker && worker.state !== 'installed') await new Promise((done) => worker.addEventListener('statechange', () => worker.state === 'installed' && done()));
    });
    assert.equal(await page.evaluate(async () => Boolean((await navigator.serviceWorker.getRegistration()).waiting)), true);
    assert.equal(await marker(), false, 'the open page must not be handed new files');
    assert.ok(!(await page.evaluate(async () => (await (await fetch('tools/text-counter/tool.js')).text()).includes('version two'))));

    // Moving to another page is when the new version takes over (this is the
    // site's only tab): the page reloads at the new address, all new.
    await page.evaluate(() => {
      window.__beforeUpdate = true;
      location.hash = '#/text-counter';
    });
    await page.waitForFunction(() => !window.__beforeUpdate && document.querySelector('#tool-text-counter > *'), null, { timeout: 10000 });
    assert.equal(await marker(), true);
    assert.deepEqual(await cacheNames(), [`benri-${v2}`], 'the old version is removed');
    assert.equal(await page.evaluate(() => document.activeElement?.tagName), 'H1');

    // A deploy with a file missing: the new worker fails to install and the
    // last complete version stays in charge.
    fs.appendFileSync(path.join(dir, 'assets/js/app.js'), '\n/* version three */\n');
    build(dir);
    missing.add('tools/timer/tool.css');
    const outcome = await page.evaluate(async () => {
      const reg = await navigator.serviceWorker.getRegistration();
      try {
        await reg.update();
      } catch (e) {
        return `rejected: ${e.name}`;
      }
      const worker = reg.installing;
      if (worker) await new Promise((done) => worker.addEventListener('statechange', () => ['redundant', 'installed'].includes(worker.state) && done()));
      return reg.waiting ? 'waiting' : 'not installed';
    });
    assert.notEqual(outcome, 'waiting');
    assert.deepEqual(await cacheNames(), [`benri-${v2}`]);
    // Offline, every tool still opens from the version two copy.
    await server.close();
    for (const id of TOOL_IDS) {
      await page.goto(`${server.url}?lang=ar#/${id}`);
      await page.waitForSelector(`#tool-${id} > *`);
      assert.equal(await page.locator(`#tool-${id} [role="alert"] .error`).count(), 0, `${id} offline`);
    }
    assert.equal(await marker(), true);
    assert.deepEqual(errors, []);
  } finally {
    await browser.close();
    await server.close().catch(() => {});
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

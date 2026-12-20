# Benri（便利）

毎日の作業に役立つ便利ツール集です。無料・登録不要で、10 言語に対応しています。
すべてのツールはブラウザの中だけで動き、入力した内容がどこかに送信されることはありません。

**English:** Benri is a free set of everyday tools in ten languages. Every tool
runs in your browser — nothing you type is sent anywhere, and the site works
offline after the first visit.

## ツール / Tools

| | |
|---|---|
| 単位変換 / Unit converter | 長さ・重さ・温度・面積・体積・速度・データ量など |
| 世界時計 / World clock | 世界の都市の現在時刻、時差の変換、会議に良い時間帯 |
| QR コード作成 / QR code maker | リンク・文章・Wi-Fi・連絡先を QR コードに。PNG / SVG で保存 |
| パスワード生成 / Password generator | 安全な乱数でパスワード・パスフレーズ・暗証番号を作成 |
| 文字数カウント / Text counter | 文字数・単語数・行数・バイト数・読む時間 |
| 日付計算 / Date calculator | 日数の計算、日付の足し引き、曜日や週番号 |
| パーセント計算 / Percentage calculator | 割合・増減・割引・チップと割り勘 |
| 色変換 / Color converter | HEX・RGB・HSL・HSV・CMYK・OKLCH の変換、コントラスト確認、配色 |
| エンコード / Text encoder | Base64・URL・HTML・16 進・Unicode・ハッシュ（SHA-256 など） |
| タイマー / Timer and stopwatch | カウントダウンとストップウォッチ |

対応言語 / Languages: English, 日本語, 简体中文, Español, Français, Deutsch,
Português, 한국어, العربية, हिन्दी

ブラウザの言語に合わせて自動で切り替わります（`?lang=ja` のように指定することもできます）。
公開したサイトでは、どのツールも言語ごとに自分のアドレスを持っているので、検索で見つかり、
リンクを共有するとその言語で紹介されます。

**English:** the site picks the language your browser asks for (or the one in
`?lang=ja`). Published, every tool has an address of its own in every
language, so search engines can find it and a shared link is previewed in that
language.

| アドレス / Address | ページ / Page |
|---|---|
| `https://<ユーザー名>.github.io/<リポジトリ名>/` | トップ（言語は自動）/ Home, language picked by the browser |
| `…/ja/` | 日本語のトップ / Home in Japanese |
| `…/ja/unit-converter/` | 日本語の単位変換 / The unit converter in Japanese |

言語は `en ja zh es fr de pt ko ar hi`、ツールは `assets/js/config.js` の `TOOL_IDS` の名前です。
以前のアドレス（`…/#/timer`、`…/?lang=ko#/timer`、`…/index.html`）もそのまま開けて、
開いたときに新しい形（`…/ko/timer/`）に置き換わります。

**English:** languages are the codes above, tools the names in `TOOL_IDS`
(`assets/js/config.js`). Old addresses (`…/#/timer`, `…/?lang=ko#/timer`,
`…/index.html`) keep working and are replaced by the new form (`…/ko/timer/`)
when they open.

## 公開のしかた / Publishing

このサイトは開発にビルドが要らない静的サイトです（公開用のページはワークフローが自動で
作ります）。GitHub Pages で無料公開できます。
最初の 1 回だけ、リポジトリの設定が 2 つ必要です（この順番で）。

1. **Settings → General → Default branch** で、既定のブランチを `main` にする
2. **Settings → Pages → Build and deployment → Source** で **GitHub Actions** を選ぶ
3. **Actions → Deploy to GitHub Pages → Run workflow** を押す（初回のみ）

以後は `main` ブランチに変更が入るたびに、自動で
`https://<ユーザー名>.github.io/<リポジトリ名>/` に公開されます。

**English:** one-time setup, in this order — make `main` the default branch
(Settings → General), set Settings → Pages → Source to **GitHub Actions**, then
run the "Deploy to GitHub Pages" workflow once from the Actions tab. After that,
every change to `main` is published automatically.

ワークフロー（`.github/workflows/pages.yml`）は `scripts/build-site.mjs` で公開用の
フォルダ `_site/` を作ります。サイトに必要なファイルだけをコピーし、10 言語 × 11 ページ
（トップと各ツール）の 110 ページを `index.html` から作ります。各ページには、その言語の
タイトルと説明（`locales/core.js` と `tools/<id>/strings.js` から）、自分のアドレス
（canonical）、全言語版へのリンク（hreflang）、リンクのプレビュー用の情報（og:）を、
公開先の完全な URL で書き込みます。JavaScript を実行しない検索エンジンにも、見出しと説明、
ほかのページへのリンク（トップから各ツールへ、ツールからトップへ）が読めます。さらに
`404.html`（知らないアドレスにはアプリの「ページがありません」を表示）、`sitemap.xml`、
`robots.txt` を作り、書き出した内容全体のハッシュを `sw.js` にバージョンとして書き込みます。足りないファイルや食い違いがあれば、
またオフライン用のファイル一覧と実際のファイルが一致しなければ、公開せずに失敗します。
公開先の URL は GitHub Pages から受け取るので、独自ドメインに変えてもファイルを直す必要は
ありません。ただし各ページには公開先の URL がそのまま書き込まれるので、独自ドメインを設定・
変更したら、**Actions → Deploy to GitHub Pages → Run workflow** でもう一度公開してください
（それまでは、新しいアドレスでは言語ごとのページが正しく開きません）。
再訪問した人には、新しい版がまとめて保存されてから、次にページを移動したときに
（タブが 1 つだけなら）切り替わります。古いファイルと新しいファイルが混ざることは
ありません。

**English:** the workflow builds the published folder `_site/` with
`scripts/build-site.mjs`. It copies only the files the site serves and writes
110 pages from `index.html` (home and each tool, in ten languages), each with
its language's title and description (from `locales/core.js` and
`tools/<id>/strings.js`), its own address (canonical), links to all its
language versions (hreflang) and link-preview tags (og:), all with the
published address in full. A search engine that does not run JavaScript still
reads its heading, its description and links on to the other pages (home to
every tool, a tool back home). It adds `404.html` (unknown addresses show the
app's own "not found" page), `sitemap.xml` and `robots.txt`, and stamps a hash
of everything it wrote into `sw.js` as its version. It fails, publishing
nothing, if anything is missing or inconsistent, or if the offline file list
and the files disagree. The address comes from GitHub Pages, so a custom
domain needs no change to any file; but every page carries the address in
full, so after setting or changing a custom domain run the workflow again
(Actions → Deploy to GitHub Pages → Run workflow) — until then the
per-language pages do not open properly at the new address. A returning
visitor's browser saves the new version whole in the background and switches
to it the next time they move to another page (when the site is open in only
one tab), so old and new files are never mixed.

検索エンジンへの登録: プロジェクトサイト（`<ユーザー名>.github.io/<リポジトリ名>/`）の
`robots.txt` はドメインの直下にないため、検索エンジンは読みません。Google Search Console
などで `…/sitemap.xml` を登録してください（独自ドメインなら `robots.txt` の `Sitemap:` 行が
そのまま使われます）。

**English:** search engines read `robots.txt` only at the root of a domain, so on
a project site (`<user>.github.io/<repo>/`) its `Sitemap:` line is not seen:
submit `…/sitemap.xml` in Google Search Console and the like. With a custom
domain the `robots.txt` line works by itself.

ほかの静的ホスティング（Cloudflare Pages、Netlify など）でも、リポジトリの中身を
そのまま配信すれば動きます（アドレスは `…/#/timer` の形）。その場合 `sw.js` は開発用
（`dev`）のままで、毎回ネットワークを先に確認し、オフラインのときだけ保存したファイルを
使います。言語ごとのアドレスを使うには、そのホストの URL で
`node scripts/build-site.mjs --base-url https://example.com --out _site` を実行し、
`_site/` を公開してください（知らないアドレスに `404.html` を返すホストが必要です）。

**English:** any other static host (Cloudflare Pages, Netlify…) can serve the
repository as it is, with `…/#/timer` addresses; `sw.js` then stays in
development mode (`dev`): network first, saved files only offline. For the
per-language addresses, run `node scripts/build-site.mjs --base-url
https://example.com --out _site` with that host's address and publish `_site/`
(the host must answer unknown addresses with `404.html`).

## 手元で動かす / Run locally

Node.js 20 以上があれば、インストールするものはありません（テストの実行には
Node.js 22 以上と Playwright が必要です）。

```bash
node tests/serve.mjs
```

`http://localhost:4173` を開きます。リポジトリをそのまま配信しているので、ビルドは不要で、
アドレスは `#/timer` の形です。公開するときと同じ形（`/ja/timer/`）を確かめるには、
ビルドしてから配信します（`--base-url` は開くアドレスと一字一句同じにします。ページは
すべてのファイルをそのアドレスから読むので、`localhost` と `127.0.0.1` を取り違えると開きません）:

**English:** this serves the repository as it is: no build, `#/timer`
addresses. To try the published form (`/ja/timer/`), build first, with exactly
the address you will open (the pages load every file from it, so `localhost`
and `127.0.0.1` are not interchangeable):

```bash
node scripts/build-site.mjs --base-url http://127.0.0.1:4173 --out _site
node tests/serve.mjs --root _site
```

`http://127.0.0.1:4173/ja/unit-converter/` を開きます（もう一度ビルドするときは、先に
`_site/` を削除します / remove `_site/` before building again）。

テスト:

```bash
npm test
```

## しくみ / How it is built

- ビルドなし・外部ライブラリなしの ES モジュール。開発中は `index.html` をそのまま配信します。
- 公開用のページは `scripts/build-site.mjs`（Node.js 20 以上、依存なし）が作ります。どの
  ページも同じアプリで、`<base href>` によってどの深さからでも同じファイルを読みます。
  アプリはアドレスからページと言語を読み、ページの移動はリロードせずに行います。
  オフライン用には、保存した 1 枚の `index.html` がどの言語・ツールのアドレスにも答えます。
- ツールは `tools/<id>/` に 1 つずつ入っています（`tool.js` と 10 言語分の `strings.js`）。
- 新しいツールの作り方は [docs/TOOL-GUIDE.md](docs/TOOL-GUIDE.md) にあります。
- 通信は一切行いません。Content-Security-Policy で外部への接続を禁止しています。

## ライセンス / License

MIT（[LICENSE](LICENSE)）。

同梱している第三者のコードとデータ / Third-party code and data included:

| | ライセンス / Licence | 場所 / Where |
|---|---|---|
| [QR Code generator library](https://www.nayuki.io/page/qr-code-generator-library) — Project Nayuki | MIT | `tools/qr-code/vendor/` |
| [EFF Large Wordlist for Passphrases](https://www.eff.org/dice) — Electronic Frontier Foundation | [CC BY 3.0 US](https://creativecommons.org/licenses/by/3.0/us/) | `tools/password-generator/wordlist.js` |

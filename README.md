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

ブラウザの言語に合わせて自動で切り替わります。`?lang=ja` のように URL で指定することもできます。

## 公開のしかた / Publishing

このサイトはビルド不要の静的サイトです。GitHub Pages で無料公開できます。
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

ワークフロー（`.github/workflows/pages.yml`）は、サイトに必要なファイルだけを
`_site/` にコピーし、検索エンジンとリンクのプレビュー用に `index.html` へ公開先の
URL を書き込み、内容のハッシュを `sw.js` にバージョンとして書き込みます。
オフライン用のファイル一覧と実際のファイルが一致しなければ、公開せずに失敗します。
再訪問した人には、新しい版がまとめて保存されてから、次にページを移動したときに
（タブが 1 つだけなら）切り替わります。古いファイルと新しいファイルが混ざることは
ありません。

**English:** the workflow copies only the files the site serves into `_site/`,
writes the published address into `index.html` (for hreflang and link
previews), and stamps a hash of the contents into `sw.js` as its version. It
fails, publishing nothing, if the offline file list and the files disagree.
A returning visitor's browser saves the new version whole in the background and
switches to it the next time they move to another page (when the site is open
in only one tab), so old and new files are never mixed.

ほかの静的ホスティング（Cloudflare Pages、Netlify など）でも、リポジトリの中身を
そのまま配信すれば動きます。その場合 `sw.js` は開発用（`dev`）のままで、毎回
ネットワークを先に確認し、オフラインのときだけ保存したファイルを使います。

## 手元で動かす / Run locally

Node.js 20 以上があれば、インストールするものはありません（テストの実行には
Node.js 22 以上と Playwright が必要です）。

```bash
node tests/serve.mjs
```

`http://localhost:4173` を開きます。

テスト:

```bash
npm test
```

## しくみ / How it is built

- ビルドなし・外部ライブラリなしの ES モジュール。`index.html` をそのまま配信します。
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

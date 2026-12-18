# @SHØJI プロフィールサイト

https://shoji.pages.dev/ のソースです。フレームワークもビルドも使わない、HTML・CSS・JavaScript だけの静的サイトで、
`main` ブランチに入れた内容がそのまま Cloudflare Pages で公開されます。

## ページ

| URL | 内容 | 編集するファイル |
| --- | --- | --- |
| `/` | プロフィール、今日の一言、作品の抜粋、最近の活動 | `index.html` |
| `/about/` | プロフィール、ID カード、特技、所属 | `about/index.html` |
| `/works/` | 作品一覧（絞り込み・検索・詳細）、GitHub リポジトリ一覧 | `works/index.html` |
| `/item/` | 使っている言語とツール | `item/index.html` |
| `/stats/` | GitHub の統計 | `stats/index.html` |
| `/lab/` | ブラウザの中だけで動く小道具 | `lab/index.html` |
| `/ctf/` | サイトに隠したフラグを探すミニ CTF | `ctf/index.html` |
| `/terminal/` | サイトをコマンドで操作するターミナル | `terminal/index.html` |
| `/contact/` | お仕事の依頼フォームと、受付番号での状況確認 | `contact/index.html` |
| `/privacy/` | 個人情報の取り扱い | `privacy/index.html` |
| `/colophon/` | サイトの仕組み、ショートカット、更新履歴 | `colophon/index.html` |
| `/v1/` | 旧バージョン（1 ページ構成）の保存版 | `v1/` |

## よくある編集

**プロフィールを直す** — `index.html` の「見出し: 値」の行（`<p><strong>職業:</strong> …</p>`）を書き換えます。
ここがターミナルの `about` コマンドの元データにもなっています。`about/index.html` にも同じ内容があるので、あわせて直してください。

**作品を追加する** — `works/index.html` の `<article class="work-card">` を 1 つコピーして書き換えます。

- `id` と `data-work` … 英数字とハイフンの短い名前（ほかと重ならないもの）
- `data-featured` … 付けるとトップページの MY WORKS にも出ます
- 画面写真は 960×600 の画像を `assets/img/works/` に置きます。なければ `work-thumb--file` の形（ファイル名の表示）にします
- `work-lang-tag` に書いたタグが、そのまま絞り込みボタンになります

トップページ・ターミナル・コマンドパレットは、このページを読み取って表示するので、ほかの場所を直す必要はありません。

**持ち物を追加する** — `item/index.html` の `<li>` を 1 つコピーして書き換えます（書き方はファイル内のコメントにあります）。

**メニューにページを足す** — `assets/js/chrome.js` の先頭にある `PAGES` に 1 行足し、`sitemap.xml` にも追記します。
新しいページは、既存のページ（例: `colophon/index.html`）をコピーして作ると、必要な読み込みがそろいます。

**GitHub のユーザー名や各種 URL** — `assets/js/config.js` にまとめてあります。

### 書き方の決まり

このサイトは Content-Security-Policy（`_headers`）で、HTML に直接書いたスクリプトやスタイルを禁止しています。

- `<script>…</script>`、`<style>…</style>`、`style="…"`、`onclick="…"` は動きません。CSS は `assets/css/`、JavaScript は `assets/js/` のファイルに書きます
- 外部のサイトから画像や API を読み込むときは、`_headers` の `img-src` / `connect-src` にそのドメインを追加します
- サイト内のリンクは `/works/` のように `/` から始めます

うっかり破っていないかは、下の「テスト」で確認できます。

`manual-handover/` のように、共通のヘッダーやスクリプトを使わず単独で完結させたページは例外です。
共通の枠は要らず、リンクは `./styles.css` のような相対パスでも書けます（参照先があるかはテストが確かめます）。
こういうページを増やすときは、`tests/site.test.mjs` の `STANDALONE` にフォルダを足してください。
足し忘れると、共通の枠が無いことをテストが知らせます。

## 依頼フォームを使えるようにする

フォームから送られた内容は、Google スプレッドシートに 1 行ずつたまります。受け口は Google Apps Script（`gas/Code.gs`）です。
`assets/js/config.js` の `contactEndpoint` が空のあいだ、フォームは「準備中」と表示されて送信できません。

### 初回の設定（10 分ほど）

1. Google スプレッドシートを新しく作ります（名前は自由。例:「依頼受付」）。
2. メニューの **拡張機能 → Apps Script** を開きます。
3. エディタに最初から入っている内容をすべて消し、このリポジトリの `gas/Code.gs` の中身を丸ごと貼り付けて保存します。
4. 上の関数の選択欄で **`setup`** を選び、**実行** を押します。
   - 初回は権限の確認が出ます。自分のアカウントを選び、「このアプリは Google で確認されていません」と出たら
     **詳細 → （プロジェクト名）（安全ではないページ）に移動 → 許可** と進みます（自分で作ったスクリプトなので問題ありません）。
   - 求められる権限は「このスプレッドシートの表示と管理」「自分に代わってメールを送信」「メールアドレスの表示」などです。
     「**すべての**スプレッドシートの参照・編集…」と出た場合は、`Code.gs` の 1 行目の `/** @OnlyCurrentDoc */` が抜けています。貼り直してください。
   - スプレッドシートに「依頼一覧」というシートができます。
5. 右上の **デプロイ → 新しいデプロイ** を押し、種類（歯車のアイコン）で **ウェブアプリ** を選びます。
   - 次のユーザーとして実行: **自分**
   - アクセスできるユーザー: **全員**
6. **デプロイ** を押すと表示される「ウェブアプリ」の URL（`https://script.google.com/macros/s/…/exec`）をコピーします。
7. `assets/js/config.js` の `contactEndpoint: ''` の `''` の中にその URL を貼り付けて、コミットします。
8. 公開されたサイトの `/contact/` からテスト送信し、シートに行が増えること・通知メールが届くことを確認します。

### 使い方

- **届いた依頼を見る** — スプレッドシートの「依頼一覧」。新しい依頼が届くと、自分の Gmail にも通知が届きます。
  通知メールにそのまま返信すると、依頼者宛てに送られます。
- **対応状況を伝える** — 「対応状況」列をプルダウンで変えると（未対応 / 確認済み / 対応中 / 完了 / 見送り）、
  依頼者がサイトで受付番号を入力したときに見える状況が変わります。名前や依頼内容は依頼者側には表示されません。
- **通知を止める・宛先を変える** — Apps Script の **プロジェクトの設定 → スクリプト プロパティ** に追加します。
  - `NOTIFY` = `off` … 通知メールを送らない
  - `NOTIFY_EMAIL` = メールアドレス … 通知の宛先を変える
- **スプレッドシートのメニュー「依頼フォーム」** から、初期設定のやり直しと、通知メールのテスト送信ができます。

### 気をつけること

- `gas/Code.gs` を書き換えたら、Apps Script 側にも貼り直したうえで
  **デプロイ → デプロイを管理 → 編集（鉛筆）→ バージョン: 新バージョン → デプロイ** とします。これを忘れると古い内容のまま動きます（URL は変わりません）。
- 入力チェックの規則は、サイト側（`assets/js/lib/validate.js`）と送信先（`gas/Code.gs`）の両方に同じものを書いています。
  片方だけ変えるとテストが失敗して知らせます。
- 受け付ける依頼の種類を変えるときは、`contact/index.html`（一覧と選択肢）・`validate.js`・`Code.gs` の 3 つをそろえます。
- いたずらで大量に送られたときに備えて、受け付ける件数に上限があります（1 分に 5 件・1 時間に 30 件）。`Code.gs` の `CONFIG.RATE` で変えられます。
- `/privacy/` には、このフォームで集める情報と保存先を書いています。運用を変えたら、ここも直してください。

## 手元で動かす

```bash
npx wrangler pages dev .
```

`_headers` や 404 ページも含めて、公開時とほぼ同じ動きを http://localhost:8788 で確認できます。
見た目だけ確認できればよいなら `python3 -m http.server` でも開けます（その場合 `_headers` は効きません）。

GitHub に push すると、Cloudflare Pages がブランチごとのプレビューを作ります。`main` に入れる前にそこで確認できます。

## テスト

```bash
node --test
```

Node.js 22 以降で動きます。追加のインストールは要りません。

- `tests/contact.test.mjs` … 依頼フォームの入力チェックと、Apps Script の受付ロジック
- `tests/lib.test.mjs` … 変換・パスワード診断・JWT・検索などの部品
- `tests/site.test.mjs` … リンク切れ、書き方の決まり（CSP）、隠しフラグの配置、`sitemap.xml` など

## そのほかのファイル

| ファイル | 役割 |
| --- | --- |
| `_headers` | Cloudflare Pages の応答ヘッダー（CSP など） |
| `404.html` | 存在しない URL で表示するページ |
| `robots.txt` / `sitemap.xml` | 検索エンジン向け |
| `llms.txt` | AI エージェント向けの、サイトの要約 |
| `.well-known/security.txt` | 脆弱性を見つけた人向けの連絡先。**`Expires` は 1 年ごとに書き換えます**（切れるとテストが知らせます） |
| `assets/img/og.png` | SNS で共有されたときに出る画像 |

## CTF のフラグを変えるとき

フラグそのものは隠し場所にだけ置いてあり、`assets/js/lib/game.js` には SHA-256 のハッシュだけを書いています。
フラグを変えるときは、隠し場所の文字列と `game.js` のハッシュの両方を書き換えます。食い違いは `node --test` が見つけます。

## 使わせてもらっているもの

- [Skill Icons](https://github.com/tandpfun/skill-icons)（MIT License）— `assets/img/icons/`
- [GitHub Profile Summary Cards](https://github.com/vn7n24fzkq/github-profile-summary-cards)
- [snk](https://github.com/Platane/snk)

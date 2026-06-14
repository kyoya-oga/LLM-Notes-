# AIニュースサイト — 実装計画

**完全無料スタート版（2026-06-14 更新）**

- **デザイン**: `design.html` を使用（ルートに配置された自己完結型デザイン仕様/プレビュー）。
  - ブラウザで `design.html` を開くと実際のサイトのビジュアル（カード一覧、記事詳細、カテゴリビューなど）がレンダリングされる。
  - タイポグラフィ、ダークテーマ、カラー、スペーシング、カードデザイン、バッジ、リンクの強調、セクションの視覚的分離などはすべて `design.html` に従う。
  - サイト名テーマ: 「観測ログ / coding-LLM digest」。
- **日本語への翻訳・要約・論評は一切行わない**（LLM呼び出しを発生させない）。英語のまま公開（v1）。
- LLM は v1 では完全に無効。将来的に「日本語化したい」となった時点で §4 のステップを有効化する。
- これにより Actions / Pages / ストレージすべて無料枠内で **完全 $0** で運用開始可能。

本計画はその**対になる技術実装計画**。趣味プロジェクトとして「最小で回す→欲しくなったら足す」を前提に、過剰な作り込みを避ける。

**重要**:
- `design.html` が唯一の公式デザイン仕様。ブラウザで開くと実際のページ群（ホームのカード一覧、記事詳細、カテゴリ一覧）が表示される。
- `src/components/` と `src/layouts/` に置くコンポーネントは `design.html` の見た目・マークアップ構造・CSS をできる限り忠実に再現する（色、フォント、余白、カードのレイアウト、バッジ、リンクの強調表示、セクションの視覚的分離など）。
- パイプラインと `pages/` は純粋なデータ配線のみ。
- 見た目に関する判断はすべて `design.html` に委ねる。

---

## 0. 確定スタックとデータフロー

```
GitHub repo (public)
  └─ GitHub Actions (cron: 1日1回)
        ① ソースから取得（arXiv キーワード絞り）
        ② 簡易フィルタ（LLM完全なし）＋ MDX生成（英語）
        ③ commit & push
              └─ push を Cloudflare Pages が検知
                    └─ Astro 5 を静的ビルド → *.pages.dev に公開
```

- **git-as-CMS**: パイプラインが生成した MDX をリポジトリにコミットする。コミットされた MDX 群がそのまま「データベース」であり、処理済み判定の状態でもある（別途 state ファイルを持たない）。
- **コスト（v1 完全無料モード）**: LLM呼び出しを一切行わないため **完全 $0**。Actions・Pages・ストレージも無料枠内。日本語化・高品質論評は将来の拡張時に LLM を有効化（その時点で初めて課金が発生）。独自ドメインなし（`*.pages.dev`）。

---

## 1. リポジトリ構成

サイトとパイプラインを1リポジトリに同居させる(モノレポ)。

```
/
├─ src/
│  ├─ content.config.ts            # Astro コンテンツコレクションのスキーマ
│  ├─ content/
│  │  └─ articles/                 # 生成された MDX（= データベース兼 状態）
│  │     └─ 2026-06-14-arxiv-2406-12345.mdx
│  ├─ layouts/
│  │  └─ Base.astro
│  ├─ components/                  # design.html のビジュアルを再現（ArticleCard, CategoryBadge など）
│  │  ├─ ArticleCard.astro
│  │  ├─ CategoryBadge.astro
│  │  └─ ...
│  └─ pages/
│     ├─ index.astro               # フィード一覧（ホーム）
│     ├─ articles/[...slug].astro  # 記事詳細
│     └─ category/[category].astro # カテゴリ別ビュー
├─ pipeline/                       # 取り込み処理（Node/TS、Actions が実行）
│  ├─ sources/
│  │  ├─ types.ts                  # Source / RawItem インターフェース
│  │  ├─ arxiv.ts                  # v1 ソース
│  │  └─ hn.ts                     # v2 で追加
│  ├─ llm.ts                       # （将来用）関連度判定+要約日本語化+論評。現在は v1 無料モードで完全にスキップ。
│  ├─ render-mdx.ts                # frontmatter付き MDX を書き出す（js-yaml 推奨）
│  ├─ existing.ts                  # 既存 MDX から処理済み source ID を読む（gray-matter 推奨）
│  ├─ slugify.ts                   # sourceId → 安全なファイル名変換（共通ユーティリティ）
│  └─ run.ts                       # オーケストレータ
├─ .github/workflows/ingest.yml
├─ astro.config.mjs
├─ package.json
└─ tsconfig.json
```

**ポイント（design.html 使用）**:
- ビジュアルの完全な仕様は `design.html`（ブラウザで開いて確認）。
- `src/components/`（ArticleCard, CategoryBadge など）と `src/layouts/Base.astro` には、`design.html` の見た目・HTML構造・クラス・スペーシングを正確に再現した実装を置く。
- パイプラインと `pages/` はデータ配線のみ（コレクション → コンポーネントへの props 受け渡し）。
- 見た目に関する創造的な実装は一切行わず、design.html に忠実に合わせる。
- v1（英語無料モード）では Abstract 表示などで対応し、後で日本語有効化するときに design.html の要約/論評セクションの視覚的分離に合わせる。

---

## 2. コンテンツモデル（MDX frontmatter スキーマ）

デザインスペックの表示項目を、Astro 5 の Content Layer API でスキーマ化する。

`src/content.config.ts`:

```ts
import { glob } from 'astro/loaders';
import { defineCollection, z } from 'astro:content';

const articles = defineCollection({
  loader: glob({ base: './src/content/articles', pattern: '**/*.mdx' }),
  schema: z.object({
    title: z.string(),                         // v1無料モードでは英語タイトル（originalTitleと同じ）。将来日本語化時に邦題を入れる
    originalTitle: z.string(),                 // 常に原文英語タイトルを保持
    category: z.enum(['model', 'paper', 'prompting']),
    source: z.string(),                        // 例: "arXiv", "Hacker News", "OpenAI Blog"
    sourceUrl: z.string().url(),               // 原文URL
    publishedAt: z.coerce.date(),              // 原文の公開日
    ingestedAt: z.coerce.date(),               // 取り込み日
    excerpt: z.string(),                       // カード用の短い抜粋（v1は英語abstractから生成）
    tags: z.array(z.string()).default([]),
    featured: z.boolean().default(false),      // 注目マーク
    sourceId: z.string(),                      // 重複判定キー（arxiv id 等）
    draft: z.boolean().default(false),         // v3 のレビューゲート用
  }),
});

export const collections = { articles };
```

- スキーマ変更後は **必ず `npx astro sync`** で型を再生成する（型エラーの温床になるので忘れずに）。
- 外部APIに由来する項目は崩れやすいので、欠けうるものは `.optional()` / `.default()` を厚めに。
- **本文(MDX body)** には v1 無料モードでは「## Abstract」セクションを置く（英語）。`excerpt` はカード用。
- 将来 LLM を有効化して日本語化する場合は「## Summary」と「## Commentary」の2セクションに切り替える（その際はデザイン側と相談）。

生成される MDX の例（v1 完全無料モード、`src/content/articles/2026-06-14-arxiv-2406-12345.mdx`）:

```mdx
---
title: "Reinforcement Learning for Code-Specialized Language Models"
originalTitle: "Reinforcement Learning for Code-Specialized Language Models"
category: "paper"
source: "arXiv"
sourceUrl: "https://arxiv.org/abs/2406.12345"
publishedAt: 2026-06-13
ingestedAt: 2026-06-14
excerpt: "We propose a new RL pipeline that incorporates execution feedback as reward. On SWE-bench-style benchmarks..."
tags: ["RL", "code-generation", "SWE-bench"]
featured: false
sourceId: "arxiv:2406.12345"
draft: false
---

## Abstract

We propose a new RL pipeline that incorporates execution feedback directly as a reward signal for training code-specialized language models. ...

[Read the full paper on arXiv](https://arxiv.org/abs/2406.12345)
```

（将来日本語版に切り替える場合は title を日本語邦題にし、本文を `## Summary` / `## Commentary` に変更する）

---

## 3. インジェストパイプライン

### オーケストレータの流れ（`pipeline/run.ts`） — v1 完全無料モード

1. `existing.ts` で既存 MDX 群から処理済みの `sourceId` 集合を読む。**これが状態管理の実体**で、別ファイルを持たない。
   - **重要**: pipeline は Astro 外の純粋 Node スクリプトのため、`getCollection` は使えない。
   - `fast-glob` + `gray-matter`（または `js-yaml`）で `src/content/articles/**/*.mdx` の frontmatter を直接パースし、`sourceId` を抽出する。
2. 各ソースアダプタから最新 N 件を取得（arXiv はすでにキーワードで強く絞っている）。
3. 処理済み `sourceId` を除外。
4. **LLM 呼び出しは完全に行わない**（v1 無料モード）。
   - 簡易フィルタ（任意）: タイトルや abstract に追加のキーワード（LLM, agent, code generation など）が含まれるかで軽く足切り（コードで実装）。
   - または arXiv の検索結果をほぼそのまま受け入れる（クエリで十分絞っているため）。
5. 残ったものを MDX として書き出す。
   - `title` = `originalTitle`（英語のまま）
   - `excerpt` = abstract の先頭 140〜180 文字程度をクリーンに切り出したもの
   - 本文は `## Abstract` + 元の abstract（要約生成は行わない）
6. 1回の実行で処理する上限を設ける（例: 10件/run）。
7. 変更があれば `src/content/articles/` を commit & push。

**MDX 書き出し（`render-mdx.ts`）の注意**（v1 無料モード）:
- frontmatter は**手書き文字列結合ではなく** `js-yaml` の `dump()` または `gray-matter` の stringify を使う。
- 本文テンプレート（英語）:
  ```
  ## Abstract

  {raw abstract}

  [Read full paper on arXiv]({sourceUrl})
  ```
- 将来 LLM を有効化したときは `## Summary` / `## Commentary`（日本語）に切り替える。

**エラーハンドリングの鉄則**: 1アイテムの失敗はそのアイテムだけスキップし、残りを継続。全体を止めない。

### ソースアダプタのインターフェース（`pipeline/sources/types.ts`）

```ts
export type RawItem = {
  sourceId: string;        // 安定したユニークID（重複判定キー）
  source: string;          // 表示名
  originalTitle: string;
  url: string;
  publishedAt: Date;
  rawText?: string;        // アブストラクト等（あれば要約の材料に）
};

export interface Source {
  name: string;
  fetch(): Promise<RawItem[]>;
}
```

### v1 ソース: arXiv（`pipeline/sources/arxiv.ts`）

理由: 完全な公開API、スクレイプ不要、3カテゴリのうち「論文」に直結。コーディング関連は `cs.SE`(ソフトウェア工学)と `cs.CL`(計算言語学)を対象に、**キーワードで軽く絞る**（ノイズ低減とLLMコスト抑制のため重要）。

**推奨初期クエリ例**（v1開始時に調整）:
```
GET http://export.arxiv.org/api/query
  ?search_query=(cat:cs.SE+OR+cat:cs.CL)+AND+(LLM+OR+"large+language+model"+OR+"language+model"+OR+agent+OR+"code+generation"+OR+"code+model"+OR+SWE-bench+OR+"code+completion")
  &sortBy=submittedDate&sortOrder=descending
  &max_results=30
```

- Atom XML を `fast-xml-parser` でパース（`removeNSPrefix: true` オプションを使うと namespace (`atom:`, `arxiv:`) 処理が楽）。
- `<id>` は通常 `http://arxiv.org/abs/2406.12345` の形なので、`sourceId = "arxiv:" + 末尾のID部分`（例: `"arxiv:2406.12345"`）とする。
- `publishedAt = <published>`、`rawText = <summary>`（アブストラクト）。
- v1 無料モードでは arXiv abstract をそのまま本文に使う（LLM要約は行わない）。全文取得は不要（著作権的にも安全）。将来日本語要約を追加する際はここが材料になる。

**ファイル名（slug）生成ルール**（重要）:
- `src/content/articles/<ingestedAt YYYY-MM-DD>-<source lower>-<sanitized sourceId>.mdx`
- 例: `2026-06-14-arxiv-2406-12345.mdx`
- `sourceId` の sanitize 規則（`pipeline` 内に `slugify.ts` 相当の純粋関数を置く）:
  - `"arxiv:2406.12345"` → `arxiv-2406-12345`（プレフィックス除去、`: . /` を `-` に置換、連続 `-` は1つに）
  - 英数字・ハイフンのみ残す。衝突はほぼ発生しないが、念のため日付プレフィックスでほぼユニーク化。

v2 で追加する HN Algolia（`https://hn.algolia.com/api/v1/search_by_date?tags=story&query=LLM&numericFilters=points>50`、JSONで扱いやすい）と各ラボの公式ブログRSSを、同じ `Source` インターフェースで足していく。

---

## 4. LLM レイヤ（`pipeline/llm.ts`） — 将来拡張用（v1 では完全スキップ）

**v1 完全無料モードではこのファイルは一切呼ばれず、LLM_API_KEY も不要。**

日本語翻訳・高品質要約・論評を追加したいタイミングで有効化する拡張ポイントとして残す。

### 有効化時の想定（参考）

v1 は**1アイテム＝1呼び出し**に、関連度判定・分類・要約・論評・抜粋・タグを全部詰める（最も安く単純）。**可能な限りプロバイダの structured output / JSON mode を活用**し、zod で検証する。

返却スキーマ（Zod で厳格に定義する）:

```json
{
  "relevant": true,
  "category": "paper",
  "titleJa": "...",
  "excerpt": "...",
  "summaryJa": "...",
  "commentaryJa": "...",
  "tags": ["...", "..."]
}
```

**実装時の推奨（有効化時）**:
- モデルが `response_format: { type: "json_object" }` や tool calling / structured outputs をサポートする場合は**積極的に使う**。
- 受信側では:
  1. コードフェンス除去
  2. `JSON.parse`
  3. Zod 検証（`.strict()` 推奨）
  4. 失敗 → そのアイテムだけ**1回リトライ**
  5. 再失敗 → ログを残してスキップ
- ネットワーク/レートエラーには指数バックオフリトライ。
- 1件ずつ順次実行。

プロンプト設計の要点（有効化時）:

- **役割**: 「コーディング分野に関わるLLMの動向を、日本語で要約・論評する技術編集者」。
- **著作権の指示を明示**: 「原文を引き写さず、必ず自分の言葉で要約せよ」。
- **category の厳密指定**: `model` / `paper` / `prompting` のみ。
- **論評**: v1 ではドラフトの種としてLLMに書かせる（後で手直し前提）。
- **出力**: JSON のみ。

**有効化の判断**:
- ここが初めて課金が発生するポイント。
- 技術日本語の質を重視 → フロンティアAPIや安価な互換API。
- 完全$0を死守 → ローカルLLM（Ollamaなど、ただしActionsで動かす場合はランナー側にGPUが必要で現実的でないため、将来的に別の方法を検討）。
- v1 開始時点では「一旦英語のまま完全無料で回す」ことを優先。

このステップをスキップしている間は、arXiv の検索クエリ精度と簡易キーワードフィルタで代用する。

---

## 5. Astro サイト

`astro.config.mjs`: 静的出力(デフォルト)。MDX 統合を入れる。SSR しないので Cloudflare アダプタは不要。

```js
import { defineConfig } from 'astro/config';
import mdx from '@astrojs/mdx';
import sitemap from '@astrojs/sitemap';

export default defineConfig({
  site: 'https://<your-project>.pages.dev',
  integrations: [mdx(), sitemap()],
});
```

各ページの責務（**design.html のビジュアルに完全に従う**）:

- **`pages/index.astro`** — `getCollection('articles')` → `publishedAt` 降順、PROD では `draft` を除外 → `design.html` に基づく `ArticleCard`（など）に正しい props で流す。カテゴリ絞り込みは `/category/[c]` へのリンクで実現。
- **`pages/articles/[...slug].astro`** — `getStaticPaths` でコレクションから全記事のルート生成。`render()` で本文（v1 は ## Abstract）をレンダリングし、frontmatter のメタ（タイトル/ソース/日付/カテゴリ）と**原文リンクを目立つ位置に**表示。`design.html` のレイアウト/コンポーネント構造に合わせる。
- **`pages/category/[category].astro`** — `['model','paper','prompting']` の3つで `getStaticPaths`、各カテゴリの一覧。`design.html` のコンポーネントにデータを渡すだけ。

（日本語化有効化時は `design.html` で示されている「要約」「論評」の視覚的分離とスタイリングに厳密に合わせる）

PROD で draft を除外する定番パターン:

```ts
const isProd = import.meta.env.PROD;
const posts = (await getCollection('articles'))
  .filter((p) => !isProd || !p.data.draft)
  .sort((a, b) => b.data.publishedAt.valueOf() - a.data.publishedAt.valueOf());
```

---

## 6. GitHub Actions ワークフロー（`.github/workflows/ingest.yml`）

```yaml
name: ingest
on:
  schedule:
    - cron: '0 0 * * *'        # 毎日 00:00 UTC = 07:00 バンコク
  workflow_dispatch: {}         # 手動実行も可能に

permissions:
  contents: write               # commit & push のため

jobs:
  ingest:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
      - uses: actions/setup-node@v4
        with: { node-version: 20 }
      - run: npm ci
      - run: npm run ingest      # = tsx pipeline/run.ts （package.json で "ingest": "tsx pipeline/run.ts" と定義）
        # env:
        #   LLM_API_KEY: ${{ secrets.LLM_API_KEY }}   # v1 無料モードでは不要。将来的に日本語化するときに有効化。
      - name: commit & push
        run: |
          git config user.name  "news-bot"
          git config user.email "bot@users.noreply.github.com"
          git add src/content/articles
          git diff --staged --quiet || (git commit -m "ingest: $(date -u +%F)" && git push)
```

- push を Cloudflare Pages の Git 連携が検知して自動デプロイ（Pages はリポジトリを見ているので、`GITHUB_TOKEN` による push でも問題なくビルドが走る）。
- v1 完全無料モードでは LLM の API キーは不要（コメントアウト推奨）。将来的に日本語要約を追加するときに `secrets.LLM_API_KEY` を追加して有効化。
- 頻度は 1日1回で十分（Pages の無料枠は月500ビルド、Actions も1日数分なので無料枠を全く圧迫しない）。
- `tsx` は軽量で Actions でも問題なく動作する（`npm ci` でインストール）。

---

## 7. フェーズ別ロードマップ

**v1 — 週末で動く最小ループ（完全無料）**
arXiv 1ソース（キーワード絞り） → LLM呼び出し完全なし → 簡易フィルタ＋MDX生成（英語タイトル＋abstractそのまま） → 自動公開。
重複排除なし・レビューゲートなし・検索なし。`draft` フィールドは用意するが未使用。
**日本語翻訳・論評は将来の拡張**。まずは「完全に無料で毎日新しい論文を拾って公開するループ」を最優先で確立する。

**v2 — ソース拡張と品質**
HN Algolia と公式ブログRSS を同じインターフェースで追加(多ソース化)。同一ニュースの重複が出るので、**埋め込みによる重複排除**を導入(Cloudflare Workers AI 無料枠 ≈ 1日1万推論、またはローカル埋め込み)。関連度フィルタを安いモデルへ分離してコスト最適化。タグ絞り込みを追加。

**v3 — 編集体験と配信**
`draft: true` で生成 →（PR か手動で draft を外して公開）の**レビューゲート**。これで「人が選別・論評する」価値が前面に出る。あわせて自サイトの RSS 出力、注目記事ピン留め、サイト内検索。

---

## 8. v1 開始前に決めること（デフォルト案つき） — 完全無料優先

| 決めること                             | デフォルト案                                                                                            |
| -------------------------------------- | ------------------------------------------------------------------------------------------------------- |
| **LLMの扱い**                          | **v1 では完全にオフ**（日本語翻訳・要約・論評なし）。APIキーも不要。日本語化したい時点で §4 を有効化   |
| 実行頻度                               | 1日1回（07:00 バンコク）                                                                                |
| v1 ソース                              | arXiv `cs.SE` + `cs.CL` + キーワード絞り（§3 の推奨クエリをベースに調整）。LLMフィルタなしでクエリ精度に依存 |
| 1実行あたり処理上限                    | 10件/run（保険）                                                                                        |
| slug / ファイル名規則                  | `<ingestedAt>-<source>-<sanitized-id>`（例 `2026-06-14-arxiv-2406-12345`）。`pipeline/slugify.ts` で統一処理 |
| コンテンツ内容（v1）                   | タイトル＝原文英語、excerpt＝abstract先頭抜粋、本文＝## Abstract + 原文abstract + リンク                 |
| パイプライン実行方法                   | `tsx`（"ingest": "tsx pipeline/run.ts"）                                                                |

**将来日本語化を有効化するときに再決定すること**:
- LLMプロバイダ/モデル（ここで初めて課金が発生）
- プロンプト詳細と日本語出力品質
- `title` を邦題に置き換えるかどうか（`originalTitle` は常に残す）

---

## 9. リスクと運用上の注意

- **ソースの腐敗**: RSS が静かに死ぬ / HTML構造が変わる。アダプタを薄く保ち、壊れても他ソースが生きるようにする。これが実質のランニングコスト（お金でなく手間）。
- **Astro 外での frontmatter 読み書き**: `existing.ts` と `render-mdx.ts` は純粋 Node。`gray-matter` / `js-yaml` を必ず使い、Astro の content API に依存しない。
- **重複**: v1 は1ソースなので問題は小さい。多ソース化(v2)と同時に重複排除を入れる（順序を守る）。
- **著作権（v1 無料モード）**: abstract をそのまま掲載する形になるため、可能な限り短く切り出した excerpt と「全文は arXiv リンク先」という明示を徹底。将来的に日本語要約を入れるときは「自分の言葉で要約せよ」を徹底。
- **品質の低下（LLMなしの代償）**: 関連度フィルタが弱く、ノイズが増える可能性あり。arXiv 検索クエリのキーワードを丁寧にチューニングすることで緩和。
- **シークレット**: public リポジトリでも repo secrets は安全。v1 では LLM キー自体が存在しないのでさらに安全。
- **初回大量投入**: 10件/run 上限で守る。LLM がない分、処理自体は非常に高速・無料。

---

## 10. 最初の一歩（完全無料 v1 向け推奨順序）

依存の少ない順に積む:

1. Astro プロジェクト初期化  
   `npm create astro@latest`（MDX + TypeScript 選択推奨）→ `@astrojs/mdx` と `sitemap` を追加 → `astro.config.mjs` を §5 の形に → `content.config.ts`（§2）を確定。  
   ダミー MDX 1枚（英語タイトル＋Abstract）を置き、`index.astro` / 詳細ページ / カテゴリページが静的生成できることを確認。  
   **`design.html` をブラウザで開いて全体のビジュアル・レイアウト・コンポーネントの見た目を把握する**（これが唯一のデザイン仕様）。`npx astro sync` を必ず実行。

2. **パイプライン基盤（LLM完全なしで完成させる）**  
   - 必要な dev 依存を追加（`tsx`, `fast-xml-parser`, `zod`, `gray-matter`, `js-yaml`, `fast-glob` など。LLM SDK は **入れない**）。
   - `pipeline/sources/arxiv.ts` と `existing.ts`（gray-matter で frontmatter 直パース）を書き。
   - `render-mdx.ts` で **英語モード** の frontmatter + `## Abstract` 本文を正しく出力できるところまで通す。
   - `npm run ingest`（tsx）がローカルで動くことを確認（LLM_API_KEY なしで成功）。
   - これで「Astro外Nodeスクリプトで状態管理する」＋「完全無料ループ」が早期にクリアできる。
   - 並行して `design.html` を参照しながら `ArticleCard` などのコンポーネントの見た目を決めていく。

3. `ingest.yml` を入れて cron 自動化、Cloudflare Pages に接続（LLM secret はまだ作らない）。

4. （任意・将来）日本語化を始めたくなったタイミングで `llm.ts` を実装し、ワークフローに LLM_API_KEY を追加。schema や MDX テンプレートも日本語版に拡張。

**手戻りを防ぐ鉄則**: §1〜§2 の `content.config.ts` と **pipeline での frontmatter 読み書き方式** を最初に固めてから進む。LLM 関連は「後から足す」ことを前提に、呼び出しを条件分岐やフラグで分離可能にしておく。

---

## 11. v1 推奨依存パッケージ（完全無料モード）

**Astro 側（サイト）**:
- `astro`, `@astrojs/mdx`, `@astrojs/sitemap`

**パイプライン側（devDependencies）** — LLM 関連は **一切不要**:
- `tsx`（TypeScript 実行）
- `fast-xml-parser`（arXiv Atom）
- `zod`（任意。frontmatter バリデーションで使う場合のみ）
- `gray-matter`（既存 MDX 読み込み）
- `js-yaml`（安全な frontmatter 書き出し）
- `fast-glob`（既存 MDX 一覧取得）

**その他**:
- `typescript`（共通）

LLM を将来有効化するときに初めて `openai` などの SDK を追加すればよい。

これらは計画策定時点の最小セット。実際に動く最小構成を確認しながら `package.json` に追加していく。
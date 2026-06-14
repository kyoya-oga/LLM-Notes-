# 観測ログ / coding-LLM digest

LLM とコーディング領域に特化したニュースサイト（論文・モデル・プロンプト手法など）。

arXiv から関連論文を毎日自動収集し、英語のまま公開しています。将来的に日本語要約や追加ソースの対応を予定しています。

- サイト名テーマ: **観測ログ / coding-LLM digest**
- デザイン仕様: [design.html](design.html)（ブラウザで開くと実際のビジュアルが確認できます）
- スタック: Astro (静的) + MDX + GitHub Actions + Cloudflare Pages

## 特徴

- LLM やコーディング関連の論文・モデル・手法を対象にしたニュースサイト
- 英語の一次情報を中心に掲載（日本語対応は将来の拡張予定）
- arXiv からの記事を GitHub Actions で定期的に取り込み、自動で公開

## プロジェクト構成

```text
/
├── .github/workflows/ingest.yml
├── pipeline/                      # データ取り込み処理（Node.js）
├── src/
│   ├── content/
│   │   └── articles/              # 記事データ（MDX）
│   ├── content.config.ts
│   ├── components/
│   │   └── ArticleCard.astro
│   ├── layouts/
│   │   └── Base.astro
│   └── pages/
│       ├── index.astro
│       ├── articles/[...slug].astro
│       ├── category/[category].astro
│       └── about.astro
├── design.html                    # デザイン仕様
├── astro.config.mjs
└── package.json
```

## コマンド

| コマンド          | 説明                                       |
| ----------------- | ------------------------------------------ |
| `npm install`     | 依存インストール                           |
| `npm run dev`     | ローカル開発サーバー起動（localhost:4321） |
| `npm run build`   | 静的ビルド（`dist/` に出力）               |
| `npm run preview` | ビルド済みサイトのローカルプレビュー       |
| `npm run ingest`  | 手動で記事を取り込む（開発用）             |

## データの更新

記事の取り込みは GitHub Actions で自動化されています。

```bash
npm run ingest
```

ローカルで手動実行すると、arXiv から新しい記事を取得して `src/content/articles/` に MDX ファイルを追加します（主に開発・デバッグ用）。

GitHub に push すると、Cloudflare Pages で自動ビルド・デプロイが行われます。

## コンテンツのスキーマ（MDX frontmatter）

```yaml
---
title: "..."
originalTitle: "..."
category: "paper" | "model" | "prompt"
source: "arXiv"
sourceUrl: "https://..."
publishedAt: "2025-05-20"
ingestedAt: "2025-05-21"
excerpt: "..."
tags: []
featured: false
sourceId: "arxiv:..."
draft: false
---

## Abstract

（本文）
```

- 本文は主に `## Abstract` セクションで構成されています
- 将来的に日本語要約などを追加する場合は構成を変更する予定です

## デプロイ

1. GitHub リポジトリに push
2. Cloudflare Pages でリポジトリを接続（Git 連携）
3. 初回ビルド後、以降は `ingest` ワークフローの push を検知して自動デプロイ

`.github/workflows/ingest.yml` で定期的に記事の取り込みが実行され、新規記事があれば自動で公開されます。手動実行も可能です。

実装時は `design.html` の見た目・構造を参考にしてください。

## 今後の予定

- 情報源の追加（Hacker News など）
- 日本語要約・解説の導入
- 検索機能やその他の改善

---

詳細はリポジトリの Issues や Discussions を参照してください。

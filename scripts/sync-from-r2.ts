/**
 * Cloudflare 完全寄せ用: R2 から最新記事をローカルに同期して Astro ビルド/プレビューで使えるようにする。
 *
 * 使い方（ローカルプレビュー時）:
 *   R2_PUBLIC_BASE=https://myainews-articles.<your-account-id>.r2.dev \
 *   npm run sync:r2
 *   npm run dev
 *
 * ビルド時も同じ（package.json の build スクリプトに組み込み済み）。
 *
 * 前提:
 * - Worker が state/articles-index.json と articles/*.mdx を R2 に置いている。
 * - バケットで Public Access を有効化している（R2.dev サブドメイン推奨）。
 * - R2_PUBLIC_BASE は Pages のビルド環境変数にも同じ値を設定する。
 */

import { writeFile, mkdir } from 'node:fs/promises';
import path from 'node:path';

const OUT_DIR = 'src/content/articles';
const PUBLIC_BASE = process.env.R2_PUBLIC_BASE || '';

if (!PUBLIC_BASE) {
  console.error('R2_PUBLIC_BASE env var が必須です（例: https://myainews-articles.xxxxx.r2.dev）');
  process.exit(1);
}

async function main() {
  console.log('[sync] R2 から記事を同期します...');

  const indexUrl = `${PUBLIC_BASE.replace(/\/$/, '')}/state/articles-index.json`;
  const res = await fetch(indexUrl);
  if (!res.ok) {
    throw new Error(`index fetch failed: ${res.status} ${indexUrl}`);
  }
  const index: Array<{ key: string; filename: string }> = await res.json();

  await mkdir(OUT_DIR, { recursive: true });

  let count = 0;
  for (const entry of index) {
    const fileUrl = `${PUBLIC_BASE.replace(/\/$/, '')}/${entry.key}`;
    const r = await fetch(fileUrl);
    if (!r.ok) {
      console.warn(`[sync] skip ${entry.filename} (${r.status})`);
      continue;
    }
    const content = await r.text();
    const filepath = path.join(OUT_DIR, entry.filename);
    await writeFile(filepath, content, 'utf8');
    count++;
  }

  console.log(`[sync] ${count} 件の記事を ${OUT_DIR} に同期しました。`);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});

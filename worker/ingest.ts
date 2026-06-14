/**
 * Cloudflare Worker — MyAINews daily ingest
 * 完全に Cloudflare 専用（Worker + Workers AI binding + R2 のみ）。
 * 余計な Node 互換・git コミット・フォールバックは一切なし。
 *
 * - Scheduled (cron) で毎日実行
 * - env.AI で Qwen を直接呼び出し
 * - 記事は R2 (articles/ プレフィックスに MDX 全文)
 * - 処理済み判定は R2 state/processed-source-ids.json
 *
 * デプロイ:
 *   npx wrangler deploy
 *
 * ローカルテスト:
 *   npx wrangler dev --test-scheduled
 *   curl "http://localhost:8787/__scheduled?cron=0+0+*+*+*"
 */

import { ArxivSource } from '../pipeline/sources/arxiv.js';
import type { RawItem } from '../pipeline/sources/types.js';
import { makeArticleFilename } from '../pipeline/slugify.js';
import { generateArticleMdx } from '../pipeline/generate-mdx.js';
import { z } from 'zod';

const EnrichedArticleSchema = z.object({
  relevant: z.boolean(),
  category: z.enum(['model', 'paper', 'prompt']),
  titleJa: z.string().min(5),
  excerpt: z.string().min(20).max(220),
  summaryJa: z.string().min(50),
  commentaryJa: z.string().min(30),
  tags: z.array(z.string()).min(1).max(6),
});
type EnrichedArticle = z.infer<typeof EnrichedArticleSchema>;

export interface Env {
  AI: Ai;
  ARTICLES_BUCKET: R2Bucket;
}

const MODEL = '@cf/qwen/qwen3-30b-a3b-fp8';
const STATE_KEY = 'state/processed-source-ids.json';
const INDEX_KEY = 'state/articles-index.json';
const ARTICLES_PREFIX = 'articles/';

type ArticleIndexEntry = {
  key: string;
  filename: string;
  sourceId: string;
  title: string;
  ingestedAt: string;
};

const SYSTEM_PROMPT = `あなたは「観測ログ / coding-LLM digest」の技術編集者です。
LLM、コード生成、エージェント、ファインチューニング、ベンチマークなど、ソフトウェア工学・機械学習の最先端動向を扱うニュースサイトの編集をしています。

ルール:
- 必ず「自分の言葉」で要約・論評せよ。原文をそのままコピーしてはいけない。
- 日本語で自然で読みやすい文章を書け（技術者向け、専門用語は適切に残す）。
- 出力は厳密なJSONオブジェクトのみ。余計な説明・コードフェンスは一切不要。
- relevant が false の場合は、他のフィールドは適当なダミーでよい。
- category は "model" | "paper" | "prompt" のいずれか1つ。
- tags は英語小文字で 3〜6個程度。`;

function buildUserPrompt(item: RawItem): string {
  const abstract = (item.rawText || '').trim().slice(0, 2800);
  return `以下の情報を分析し、指定のJSONで出力せよ。

タイトル: ${item.originalTitle}
URL: ${item.url}

アブストラクト:
${abstract}

出力JSONスキーマ:
{
  "relevant": boolean,
  "category": "model" | "paper" | "prompt",
  "titleJa": string,
  "excerpt": string,
  "summaryJa": string,
  "commentaryJa": string,
  "tags": string[]
}`;
}

async function enrichWithQwen(env: Env, item: RawItem): Promise<EnrichedArticle | null> {
  const messages = [
    { role: 'system' as const, content: SYSTEM_PROMPT },
    { role: 'user' as const, content: buildUserPrompt(item) },
  ];

  try {
    const result = await env.AI.run(MODEL, {
      messages,
      max_tokens: 1200,
      temperature: 0.4,
      top_p: 0.9,
    });

    const raw = (result as any)?.response ?? JSON.stringify(result);
    let cleaned = String(raw)
      .replace(/```json|```/g, '')
      .replace(/^[\s\S]*?(\{[\s\S]*\})/, '$1')
      .trim();

    const last = cleaned.lastIndexOf('}');
    if (last > 0) cleaned = cleaned.slice(0, last + 1);

    const parsed = JSON.parse(cleaned);
    const validated = EnrichedArticleSchema.safeParse(parsed);

    if (!validated.success) {
      console.warn('[worker] zod validation failed', validated.error.issues);
      return null;
    }
    if (!validated.data.relevant) {
      console.log(`[worker] not relevant: ${item.originalTitle}`);
      return null;
    }
    return validated.data;
  } catch (err) {
    console.error('[worker] AI error', (err as Error).message);
    return null;
  }
}

async function getProcessedSourceIds(bucket: R2Bucket): Promise<Set<string>> {
  const obj = await bucket.get(STATE_KEY);
  if (!obj) return new Set();
  try {
    const ids: string[] = await obj.json();
    return new Set(ids);
  } catch {
    return new Set();
  }
}

async function saveProcessedSourceIds(bucket: R2Bucket, ids: Set<string>) {
  const arr = Array.from(ids);
  await bucket.put(STATE_KEY, JSON.stringify(arr), {
    httpMetadata: { contentType: 'application/json' },
  });
}

export default {
  async scheduled(event: ScheduledEvent, env: Env, ctx: ExecutionContext) {
    console.log('[worker] ingest cron started', event.scheduledTime);

    const bucket = env.ARTICLES_BUCKET;

    // R2 から処理済み ID を取得（これが唯一の state）
    const existing = await getProcessedSourceIds(bucket);
    console.log(`[worker] already processed: ${existing.size}`);

    const source = new ArxivSource();
    const items = await source.fetch();

    const newItems = items.filter((it) => !existing.has(it.sourceId));
    console.log(`[worker] new candidates: ${newItems.length}`);

    const filtered = newItems.filter((it) => {
      const hay = (it.originalTitle + ' ' + (it.rawText || '')).toLowerCase();
      return /(llm|language model|agent|code|prompt|swe-bench|rlhf|fine.?tune)/i.test(hay);
    });

    const toProcess = filtered.slice(0, 12);
    console.log(`[worker] will process: ${toProcess.length}`);

    const now = new Date();
    let processedCount = 0;
    const newIndexEntries: ArticleIndexEntry[] = [];

    for (const item of toProcess) {
      try {
        const enriched = await enrichWithQwen(env, item);
        if (!enriched) continue;

        const frontmatter = {
          title: enriched.titleJa,
          originalTitle: item.originalTitle,
          category: enriched.category,
          source: item.source,
          sourceUrl: item.url,
          publishedAt: item.publishedAt.toISOString().slice(0, 10),
          ingestedAt: now.toISOString().slice(0, 10),
          excerpt: enriched.excerpt,
          tags: enriched.tags,
          featured: false,
          sourceId: item.sourceId,
          draft: false,
          titleJa: enriched.titleJa,
          summaryJa: enriched.summaryJa,
          commentaryJa: enriched.commentaryJa,
        };

        const abstract = item.rawText || 'No abstract available.';
        const mdxContent = generateArticleMdx(frontmatter, abstract);
        const filename = makeArticleFilename(now, item.source, item.sourceId);
        const key = `${ARTICLES_PREFIX}${filename}`;

        await bucket.put(key, mdxContent, {
          httpMetadata: { contentType: 'text/markdown; charset=utf-8' },
          customMetadata: {
            sourceId: item.sourceId,
            title: item.originalTitle,
          },
        });

        existing.add(item.sourceId);
        processedCount++;
        newIndexEntries.push({
          key,
          filename,
          sourceId: item.sourceId,
          title: item.originalTitle,
          ingestedAt: now.toISOString().slice(0, 10),
        });

        console.log(`[worker] wrote ${filename}`);
      } catch (err) {
        console.error(`[worker] failed ${item.sourceId}:`, (err as Error).message);
      }
    }

    if (processedCount > 0) {
      await saveProcessedSourceIds(bucket, existing);

      // インデックスを更新（サイトビルドが R2 から全記事を取れるように）
      let currentIndex: ArticleIndexEntry[] = [];
      const existingIdx = await bucket.get(INDEX_KEY);
      if (existingIdx) {
        try { currentIndex = await existingIdx.json(); } catch {}
      }
      const merged = [
        ...currentIndex.filter(e => !newIndexEntries.some(n => n.sourceId === e.sourceId)),
        ...newIndexEntries,
      ];
      await bucket.put(INDEX_KEY, JSON.stringify(merged), {
        httpMetadata: { contentType: 'application/json' },
      });
    }

    console.log(`[worker] ingest complete. new articles: ${processedCount}`);
  },
};
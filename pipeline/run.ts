import { getExistingSourceIds } from './existing.js';
import { ArxivSource } from './sources/arxiv.js';
import type { RawItem } from './sources/types.js';
import { writeArticleMdx } from './render-mdx.js';
import { enrichWithQwen, EnrichedArticleSchema } from './llm.js';

const MAX_PER_RUN = 10;

/**
 * v2 以降は LLM (Qwen) が主役。
 * 環境変数 CLOUDFLARE_ACCOUNT_ID / CLOUDFLARE_API_TOKEN が無い場合は
 * 古いヒューリスティックフォールバック（v1無料モード相当）で動く。
 */
function shouldUseLLM(): boolean {
  return !!(process.env.CLOUDFLARE_ACCOUNT_ID && process.env.CLOUDFLARE_API_TOKEN);
}

function truncateExcerpt(text: string, max = 170): string {
  const clean = text.replace(/\s+/g, ' ').trim();
  if (clean.length <= max) return clean;
  const cut = clean.slice(0, max - 1);
  const lastSpace = cut.lastIndexOf(' ');
  return (lastSpace > 60 ? cut.slice(0, lastSpace) : cut) + '…';
}

/**
 * LLMが使えないときのフォールバック（v1互換）。
 */
function guessCategory(item: RawItem): 'model' | 'paper' | 'prompt' {
  const t = (item.originalTitle + ' ' + (item.rawText || '')).toLowerCase();

  if (/(prompt|prompting|few-shot|chain.?of|scratchpad|scaffolding|tool.?schema|instruction.?tune|system.?prompt)/i.test(t)) {
    return 'prompt';
  }
  if (/(model|weights|open.?weight|release|qwen|llama|deepseek|mistral|claude|gpt|gemini|phi|codellama|starcoder).*?(model|weights|release|benchmark)/i.test(t) ||
      /(open.?source|open.?weight|quantiz)/i.test(t)) {
    return 'model';
  }
  return 'paper';
}

async function main() {
  const useLLM = shouldUseLLM();
  console.log(`[ingest] starting ${useLLM ? 'v2 Qwen mode (Workers AI)' : 'v1 free mode (no LLM fallback)'}`);

  const existing = await getExistingSourceIds();
  console.log(`[ingest] existing sourceIds: ${existing.size}`);

  const sources = [new ArxivSource()];
  const newItems: RawItem[] = [];

  for (const src of sources) {
    console.log(`[ingest] fetching from ${src.name}...`);
    const items = await src.fetch();
    for (const it of items) {
      if (existing.has(it.sourceId)) continue;
      newItems.push(it);
    }
  }

  console.log(`[ingest] ${newItems.length} new candidate(s) before limit`);

  // 簡易キーワードフィルタ（arXivクエリを補完）
  const filtered = newItems.filter((it) => {
    const hay = (it.originalTitle + ' ' + (it.rawText || '')).toLowerCase();
    return /(llm|language model|agent|code|prompt|swe-bench|rlhf|fine.?tune)/i.test(hay);
  });

  const toProcess = filtered.slice(0, MAX_PER_RUN);
  console.log(`[ingest] processing ${toProcess.length} item(s) ${useLLM ? 'with Qwen' : 'with heuristic'}`);

  let written = 0;
  const now = new Date();

  for (const item of toProcess) {
    try {
      const abstract = item.rawText || 'No abstract available.';

      if (useLLM) {
        // === v2: Qwenで本格エンリッチ ===
        const enriched = await enrichWithQwen(item);

        if (!enriched) {
          console.log(`[ingest] LLM skipped or not relevant: ${item.originalTitle}`);
          continue; // 価値なし or エラー時はスキップ（ノイズ低減）
        }

        const frontmatter = {
          title: enriched.titleJa,           // 表示タイトルは日本語優先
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

        const file = await writeArticleMdx(frontmatter, abstract);
        console.log(`[ingest] wrote ${file}  [${enriched.category}] (Qwen)`);
        written++;
      } else {
        // === v1 fallback ===
        const category = guessCategory(item);
        const excerpt = truncateExcerpt(abstract, 165);

        const frontmatter = {
          title: item.originalTitle,
          originalTitle: item.originalTitle,
          category,
          source: item.source,
          sourceUrl: item.url,
          publishedAt: item.publishedAt.toISOString().slice(0, 10),
          ingestedAt: now.toISOString().slice(0, 10),
          excerpt,
          tags: [],
          featured: false,
          sourceId: item.sourceId,
          draft: false,
        };

        const file = await writeArticleMdx(frontmatter, abstract);
        console.log(`[ingest] wrote ${file}  [${category}] (fallback)`);
        written++;
      }
    } catch (err) {
      console.error(`[ingest] failed to process ${item.sourceId}:`, (err as Error).message);
    }
  }

  console.log(`[ingest] done. ${written} new article(s) written.`);
}

main().catch((err) => {
  console.error('[ingest] fatal error:', err);
  process.exit(1);
});

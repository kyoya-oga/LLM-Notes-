import { glob } from 'astro/loaders';
import { defineCollection, z } from 'astro:content';

const articles = defineCollection({
  loader: glob({ base: './src/content/articles', pattern: '**/*.mdx' }),
  schema: z.object({
    title: z.string(),                    // 表示用タイトル（v2以降は主に titleJa を使う）
    originalTitle: z.string(),            // 常に英語の原題を保持
    category: z.enum(['model', 'paper', 'prompt']),
    source: z.string(),
    sourceUrl: z.string().url(),
    publishedAt: z.coerce.date(),
    ingestedAt: z.coerce.date(),
    excerpt: z.string(),                  // カード用（v2は日本語抜粋）
    tags: z.array(z.string()).default([]),
    featured: z.boolean().default(false),
    sourceId: z.string(),
    draft: z.boolean().default(false),

    // === v2: Qwen日本語化で追加 ===
    titleJa: z.string().optional(),       // 日本語タイトル（優先表示）
    summaryJa: z.string().optional(),     // 本文用日本語要約
    commentaryJa: z.string().optional(),  // 技術論評
  }),
});

export const collections = { articles };

export type ArticleFrontmatter = {
  title: string;
  originalTitle: string;
  category: 'model' | 'paper' | 'prompt';
  source: string;
  sourceUrl: string;
  publishedAt: string; // ISO date
  ingestedAt: string; // ISO date
  excerpt: string;
  tags: string[];
  featured: boolean;
  sourceId: string;
  draft: boolean;

  // v2 (Qwen日本語化) で追加（任意）
  titleJa?: string;
  summaryJa?: string;
  commentaryJa?: string;
};

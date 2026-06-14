import { writeFile, mkdir } from 'node:fs/promises';
import path from 'node:path';
import { makeArticleFilename } from './slugify.js';
import { generateArticleMdx } from './generate-mdx.js';
import type { ArticleFrontmatter } from './types.js';

import type { ArticleFrontmatter } from './types.js';
export type { ArticleFrontmatter };

const OUT_DIR = 'src/content/articles';

export async function writeArticleMdx(frontmatter: ArticleFrontmatter, abstract: string): Promise<string> {
  await mkdir(OUT_DIR, { recursive: true });

  const ingested = new Date(frontmatter.ingestedAt);
  const filename = makeArticleFilename(ingested, frontmatter.source, frontmatter.sourceId);
  const filepath = path.join(OUT_DIR, filename);

  const content = generateArticleMdx(frontmatter, abstract);

  await writeFile(filepath, content, 'utf8');
  return filepath;
}

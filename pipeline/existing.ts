import fg from 'fast-glob';
import matter from 'gray-matter';
import { readFile } from 'node:fs/promises';
import path from 'node:path';

const ARTICLES_GLOB = 'src/content/articles/**/*.mdx';

/**
 * Read all existing MDX and extract the set of sourceId values.
 * This acts as the "already processed" state (git-as-CMS).
 */
export async function getExistingSourceIds(): Promise<Set<string>> {
  const files = await fg(ARTICLES_GLOB, { absolute: true });
  const ids = new Set<string>();

  for (const file of files) {
    try {
      const raw = await readFile(file, 'utf8');
      const { data } = matter(raw);
      if (data?.sourceId && typeof data.sourceId === 'string') {
        ids.add(data.sourceId);
      }
    } catch (err) {
      // One bad file should not stop the whole process
      console.warn(`[existing] failed to parse ${path.basename(file)}:`, (err as Error).message);
    }
  }

  return ids;
}

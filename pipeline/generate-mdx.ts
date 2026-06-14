import yaml from 'js-yaml';
import type { ArticleFrontmatter } from './types.js';

/**
 * Pure, side-effect free function to generate the complete MDX file content.
 * Safe to import and use from Workers (and Node).
 */
export function generateArticleMdx(frontmatter: ArticleFrontmatter, abstract: string): string {
  const fm = yaml.dump(frontmatter, {
    lineWidth: 120,
    noRefs: true,
    sortKeys: false,
  }).trim();

  const safeAbstract = abstract.trim().replace(/[{}]/g, '\\$&');

  let body: string;

  if (frontmatter.summaryJa || frontmatter.commentaryJa) {
    body = `## Summary

${frontmatter.summaryJa || '（要約未生成）'}

## Commentary

${frontmatter.commentaryJa || '（論評未生成）'}

---

## Original Abstract

${safeAbstract}

[Read the full paper on ${frontmatter.source}](${frontmatter.sourceUrl})
`;
  } else {
    body = `## Abstract

${safeAbstract}

[Read the full paper on ${frontmatter.source}](${frontmatter.sourceUrl})
`;
  }

  return `---\n${fm}\n---\n\n${body}`;
}

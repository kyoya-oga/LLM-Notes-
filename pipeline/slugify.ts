/**
 * Convert sourceId to safe filename segment.
 * "arxiv:2406.12345" -> "arxiv-2406-12345"
 * Only alphanum + single hyphens.
 */
export function slugifySourceId(sourceId: string): string {
  // Strip common source prefixes so filename doesn't double "arxiv-arxiv"
  const stripped = sourceId.replace(/^(arxiv|hn|blog)[:/]/i, '');
  return stripped
    .replace(/[^a-zA-Z0-9]+/g, '-')
    .replace(/-+/g, '-')
    .replace(/^-|-$/g, '')
    .toLowerCase();
}

/**
 * Generate the mdx filename: <ingested YYYY-MM-DD>-<source lower>-<sanitized>.mdx
 */
export function makeArticleFilename(ingestedAt: Date, source: string, sourceId: string): string {
  const date = ingestedAt.toISOString().slice(0, 10);
  const src = source.toLowerCase().replace(/[^a-z0-9]+/g, '');
  const idPart = slugifySourceId(sourceId);
  return `${date}-${src}-${idPart}.mdx`;
}

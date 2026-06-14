import { XMLParser } from 'fast-xml-parser';
import type { RawItem, Source } from './types.js';

// v1 query: cs.SE + cs.CL + LLM/agent/code keywords, recent first
const ARXIV_QUERY = '(cat:cs.SE+OR+cat:cs.CL)+AND+(LLM+OR+"large+language+model"+OR+"language+model"+OR+agent+OR+"code+generation"+OR+"code+model"+OR+SWE-bench+OR+"code+completion"+OR+"code+review")';
const MAX_RESULTS = 30;

const parser = new XMLParser({
  ignoreAttributes: false,
  removeNSPrefix: true, // turns atom:entry -> entry, arxiv:primary_category etc.
});

export class ArxivSource implements Source {
  name = 'arXiv';

  async fetch(): Promise<RawItem[]> {
    const url = `http://export.arxiv.org/api/query?search_query=${ARXIV_QUERY}&sortBy=submittedDate&sortOrder=descending&max_results=${MAX_RESULTS}`;

    const res = await fetch(url, {
      headers: { 'User-Agent': 'myainews-ingest/0.1 (+https://github.com/)' },
    });
    if (!res.ok) {
      throw new Error(`arXiv API error ${res.status}`);
    }

    const xml = await res.text();
    const json = parser.parse(xml);

    const feed = json?.feed;
    const entries: any[] = Array.isArray(feed?.entry) ? feed.entry : feed?.entry ? [feed.entry] : [];

    const items: RawItem[] = [];

    for (const e of entries) {
      try {
        // id is usually https://arxiv.org/abs/2406.12345
        const idUrl: string = e.id || '';
        const match = idUrl.match(/arxiv\.org\/abs\/([0-9.]+[vV]?\d*)/i);
        const arxivId = match ? match[1] : (e.id || '').split('/').pop() || '';
        const sourceId = `arxiv:${arxivId}`;

        const title = (e.title || '').replace(/\s+/g, ' ').trim();
        if (!title || !arxivId) continue;

        const published = e.published ? new Date(e.published) : new Date();
        const summary = (e.summary || '').replace(/\s+/g, ' ').trim();

        items.push({
          sourceId,
          source: 'arXiv',
          originalTitle: title,
          url: `https://arxiv.org/abs/${arxivId}`,
          publishedAt: published,
          rawText: summary,
        });
      } catch (err) {
        console.warn('[arxiv] skip bad entry:', (err as Error).message);
      }
    }

    return items;
  }
}

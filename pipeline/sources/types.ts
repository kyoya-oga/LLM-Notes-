export type RawItem = {
  sourceId: string; // stable unique ID e.g. "arxiv:2406.12345"
  source: string; // display name "arXiv"
  originalTitle: string;
  url: string;
  publishedAt: Date;
  rawText?: string; // abstract etc.
};

export interface Source {
  name: string;
  fetch(): Promise<RawItem[]>;
}

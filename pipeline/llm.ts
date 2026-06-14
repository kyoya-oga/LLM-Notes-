import { z } from 'zod';

/**
 * Qwen3 (Workers AI) を使った記事エンリッチメント層
 * - モデル: @cf/qwen/qwen3-30b-a3b-fp8 （バランスの良い中華製、コスト効率良好、日本語強い）
 * - 目的: 論文/モデル/手法の技術ニュースを、日本語で簡潔に要約・論評・分類
 * - 完全構造化出力（Zod検証）
 *
 * 呼び出し方:
 *   - GitHub Actions（Node）から: Cloudflare REST API経由（アカウントトークン必要）
 *   - 将来 Worker から: env.AI binding 経由に切り替えやすい設計にしてある
 */

export const EnrichedArticleSchema = z.object({
  relevant: z.boolean().describe('LLM/コーディング分野として価値があるか'),
  category: z.enum(['model', 'paper', 'prompt']).describe('3カテゴリのいずれか'),
  titleJa: z.string().min(5).describe('自然で魅力的な日本語タイトル（原題の意訳でOK、キャッチーにする）'),
  excerpt: z.string().min(20).max(220).describe('カード用短い抜粋（140-200文字程度、日本語で要約したもの）'),
  summaryJa: z.string().min(50).describe('本文用の日本語要約（主要な貢献・手法・結果を自分の言葉で300-600文字程度）'),
  commentaryJa: z.string().min(30).describe('技術編集者としての短い論評・所感・文脈（200-500文字。なぜ重要か、関連トレンドなど）'),
  tags: z.array(z.string()).min(1).max(6).describe('関連タグ（英語小文字、llm, agent, code-generation など 3〜5個）'),
});

export type EnrichedArticle = z.infer<typeof EnrichedArticleSchema>;

const MODEL = '@cf/qwen/qwen3-30b-a3b-fp8';

const SYSTEM_PROMPT = `あなたは「観測ログ / coding-LLM digest」の技術編集者です。
LLM、コード生成、エージェント、ファインチューニング、ベンチマークなど、ソフトウェア工学・機械学習の最先端動向を扱うニュースサイトの編集をしています。

ルール:
- 必ず「自分の言葉」で要約・論評せよ。原文をそのままコピーしてはいけない。
- 日本語で自然で読みやすい文章を書け（技術者向け、専門用語は適切に残す）。
- 出力は厳密なJSONオブジェクトのみ。余計な説明・コードフェンスは一切不要。
- relevant が false の場合は、他のフィールドは適当なダミーでよい（後でフィルタされる）。
- category は "model"（モデルリリース・ウェイト）、"paper"（研究論文）、"prompt"（プロンプト手法・エージェント設計）のいずれか1つだけ。
- tags は英語小文字で、一般的で検索されやすいものに（重複なし）。
- 著作権に配慮し、要約は抽象化せよ。`;

function buildUserPrompt(item: {
  originalTitle: string;
  rawText?: string;
  url: string;
}): string {
  const abstract = (item.rawText || '').trim().slice(0, 2800); // 長すぎるabstractは切り詰め（neurons節約）
  return `以下のarXiv論文（または類似情報）を分析し、指定のJSON形式で出力せよ。

タイトル: ${item.originalTitle}
URL: ${item.url}

アブストラクト:
${abstract}

上記を基に、LLM/コーディング分野としての価値を判断し、日本語で要約・論評せよ。
出力は以下のJSONスキーマに**厳密に従う**こと:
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

/**
 * Workers AI (Qwen) を呼び出してエンリッチ。
 * 現在は Cloudflare REST API 経由（Actions/Node 対応）。
 * 将来 Worker binding に切り替える場合はこの関数をオーバーライド or 分岐。
 */
export async function enrichWithQwen(item: {
  originalTitle: string;
  rawText?: string;
  url: string;
}): Promise<EnrichedArticle | null> {
  const accountId = process.env.CLOUDFLARE_ACCOUNT_ID;
  const apiToken = process.env.CLOUDFLARE_API_TOKEN; // Workers AI 読み取り権限が必要

  if (!accountId || !apiToken) {
    console.warn('[llm] CLOUDFLARE_ACCOUNT_ID / CLOUDFLARE_API_TOKEN が未設定。LLMスキップ');
    return null;
  }

  const messages = [
    { role: 'system', content: SYSTEM_PROMPT },
    { role: 'user', content: buildUserPrompt(item) },
  ];

  const url = `https://api.cloudflare.com/client/v4/accounts/${accountId}/ai/run/${MODEL}`;

  try {
    const res = await fetch(url, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${apiToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        messages,
        // Qwen3 は response_format や function calling に対応しているはず。まずは素のJSONを強制。
        max_tokens: 1200,
        temperature: 0.4,
        top_p: 0.9,
        // 必要なら response_format: { type: "json_object" } を追加してテスト
      }),
    });

    if (!res.ok) {
      const text = await res.text();
      console.error('[llm] Workers AI error', res.status, text);
      return null;
    }

    const json = await res.json() as any;
    const rawOutput = json?.result?.response ?? json?.result ?? '';

    // よくある失敗パターンを除去（コードフェンス、余計な前置き）
    let cleaned = String(rawOutput)
      .replace(/```json|```/g, '')
      .replace(/^[\s\S]*?(\{[\s\S]*\})/, '$1') // 先頭のゴミを落とす
      .trim();

    // 末尾に余計なゴミがある場合の保険
    const lastBrace = cleaned.lastIndexOf('}');
    if (lastBrace > 0) cleaned = cleaned.slice(0, lastBrace + 1);

    const parsed = JSON.parse(cleaned);
    const validated = EnrichedArticleSchema.safeParse(parsed);

    if (!validated.success) {
      console.warn('[llm] Zod validation failed:', validated.error.issues);
      return null;
    }

    if (!validated.data.relevant) {
      console.log(`[llm] not relevant: ${item.originalTitle}`);
      return null;
    }

    return validated.data;
  } catch (err) {
    console.error('[llm] enrichWithQwen failed:', (err as Error).message);
    return null;
  }
}

/**
 * 将来の Worker binding 版のインターフェース（参考）。
 * Worker 側で実装する場合はこれに近い形になる。
 *
 * export async function enrichWithQwenBinding(env: { AI: Ai }, item) {
 *   const result = await env.AI.run(MODEL, { messages, max_tokens: 1200, temperature: 0.4 });
 *   ... parse + Zod
 * }
 */

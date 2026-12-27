import Anthropic from "@anthropic-ai/sdk";

/** 分析用モデル（レポート・週間予測・年間総括） */
export const ANALYSIS_MODEL = "claude-opus-5-6";

let _client: Anthropic | null = null;
function getClient(): Anthropic {
  if (!_client) _client = new Anthropic({ apiKey: process.env.ANTHROPIC_API_KEY });
  return _client;
}

/**
 * ストリーミングで生成してテキストを返す（長時間の生成でも接続が切れないように）。
 * schema を渡すと、そのJSONスキーマに従うJSON文字列を返す。
 */
export async function complete(params: {
  system: string;
  user: string;
  maxTokens?: number;
  schema?: Record<string, unknown>;
}): Promise<string> {
  const message = await getClient()
    .messages.stream({
      model: ANALYSIS_MODEL,
      max_tokens: params.maxTokens ?? 16000,
      system: params.system,
      messages: [{ role: "user", content: params.user }],
      output_config: {
        effort: "medium",
        ...(params.schema ? { format: { type: "json_schema" as const, schema: params.schema } } : {}),
      },
    })
    .finalMessage();

  const text = message.content
    .filter((b): b is Anthropic.TextBlock => b.type === "text")
    .map((b) => b.text)
    .join("");
  if (!text) throw new Error(`Claude APIから本文が返りませんでした (stop_reason: ${message.stop_reason})`);
  if (message.stop_reason === "max_tokens") console.warn("Claude APIの出力が上限に達し、途中で切れている可能性があります");
  return text;
}

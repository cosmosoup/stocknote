import { getSupabase } from "./supabase";
import type { AiKind, AiMode, AiTier } from "@/types";

/**
 * どのAIで作るかの設定（settings テーブルの `ai_mode`）。
 * 優先順位: 手動で選んだもの > 高度モードの期間中 > 種類ごとの普段の設定
 */
const DEFAULT: AiMode = { daily: "light", weekly: "deep", annual: "deep", boost_until: null };

const todayJst = () => new Date(Date.now() + 9 * 3600000).toISOString().slice(0, 10);

export const isTier = (v: unknown): v is AiTier => v === "light" || v === "deep";

export async function getAiMode(): Promise<AiMode> {
  const { data } = await getSupabase().from("settings").select("value").eq("key", "ai_mode").maybeSingle();
  return data ? { ...DEFAULT, ...(JSON.parse((data as { value: string }).value) as Partial<AiMode>) } : DEFAULT;
}

export async function saveAiMode(mode: AiMode): Promise<void> {
  const { error } = await getSupabase().from("settings").upsert([{ key: "ai_mode", value: JSON.stringify(mode) }], { onConflict: "key" });
  if (error) throw new Error(`AI設定の保存に失敗: ${error.message}`);
}

export async function resolveTier(kind: AiKind, requested?: unknown): Promise<AiTier> {
  if (isTier(requested)) return requested;
  const mode = await getAiMode();
  return mode.boost_until && mode.boost_until >= todayJst() ? "deep" : mode[kind];
}

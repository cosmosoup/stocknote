"use client";

import { useEffect, useState } from "react";
import type { AiKind, AiMode, AiTier } from "@/types";

const ROWS: { kind: AiKind; label: string }[] = [
  { kind: "daily", label: "毎朝のレポート" },
  { kind: "weekly", label: "週間予測" },
  { kind: "annual", label: "年間総括" },
];
const TIERS: { tier: AiTier; label: string }[] = [{ tier: "light", label: "軽め" }, { tier: "deep", label: "じっくり" }];

const dayAfter = (n: number) => new Date(Date.now() + 9 * 3600000 + n * 86400000).toISOString().slice(0, 10);

/** 自動で作るときに使うAIの設定 */
export default function AiModeCard() {
  const [mode, setMode] = useState<AiMode | null>(null);
  const [message, setMessage] = useState("");

  useEffect(() => {
    fetch("/api/ai-mode").then((r) => r.json()).then((d: AiMode) => setMode(d)).catch(() => setMessage("設定を読み込めませんでした"));
  }, []);

  const save = async (next: AiMode) => {
    const prev = mode;
    setMode(next);
    const res = await fetch("/api/ai-mode", { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify(next) }).catch(() => null);
    if (!res?.ok) { setMode(prev); setMessage("保存できませんでした"); return; }
    setMessage("保存しました");
  };

  if (!mode) return <div className="sn-card p-5 text-sm text-slate-400">{message || "AI設定を読み込み中…"}</div>;
  const boosted = !!mode.boost_until && mode.boost_until >= dayAfter(0);

  return (
    <section className="sn-card p-5">
      <h2 className="text-sm font-bold">自動作成に使うAI</h2>
      <p className="text-xs text-slate-400 mt-1">軽め = Sonnet（費用は約半分）／じっくり = Opus。手動で作るときは、その都度選べます。</p>
      <div className="mt-3 space-y-2">
        {ROWS.map((r) => (
          <div key={r.kind} className="flex items-center justify-between gap-3">
            <span className="text-sm">{r.label}</span>
            <div className="flex rounded-full bg-slate-100 p-1">
              {TIERS.map((t) => (
                <button key={t.tier} onClick={() => void save({ ...mode, [r.kind]: t.tier })}
                  className={`px-3 py-1 rounded-full text-xs font-semibold ${mode[r.kind] === t.tier ? "bg-[#0b1220] text-white" : "text-slate-500"}`}>
                  {t.label}
                </button>
              ))}
            </div>
          </div>
        ))}
      </div>
      <div className="mt-4 pt-4 border-t border-slate-100">
        <div className="text-sm font-bold">高度モード（期限つき）</div>
        <p className="text-xs text-slate-400 mt-0.5">
          {boosted ? `${mode.boost_until} まで、自動作成はすべて「じっくり」です` : "相場が難しい期間だけ、すべて「じっくり」にします。期限が過ぎると自動で元に戻ります"}
        </p>
        <div className="flex gap-2 mt-2">
          {[["1週間", 7], ["1か月", 30]].map(([label, days]) => (
            <button key={label} onClick={() => void save({ ...mode, boost_until: dayAfter(days as number) })} className="px-3 py-1.5 rounded-full bg-slate-100 text-xs font-semibold text-slate-600">{label}</button>
          ))}
          {boosted && <button onClick={() => void save({ ...mode, boost_until: null })} className="px-3 py-1.5 rounded-full bg-rose-50 text-xs font-semibold text-rose-600">解除</button>}
        </div>
      </div>
      {message && <p className="text-xs text-slate-400 mt-2">{message}</p>}
    </section>
  );
}

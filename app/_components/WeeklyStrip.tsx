"use client";

import { useEffect, useState } from "react";
import type { WeekRecord } from "@/types";

/** ホーム上部に出す今週の予測のまとめ */
export default function WeeklyStrip() {
  const [week, setWeek] = useState<WeekRecord | null>(null);

  useEffect(() => {
    fetch("/api/weekly")
      .then((r) => r.json())
      .then((d: { weeks?: WeekRecord[] }) => setWeek(d.weeks?.[0] ?? null))
      .catch(() => {});
  }, []);

  if (!week) return null;
  const hit = week.picks.filter((p) => p.result?.hit).length;

  return (
    <a href="/weekly" className="block max-w-[880px] mx-auto px-4 pt-1">
      <div className="sn-card p-4 page-enter">
        <div className="flex items-center justify-between mb-2.5">
          <span className="text-sm font-bold">{week.graded_at ? "前回の予測の結果" : "今週の予測"}</span>
          <span className="text-xs text-slate-400">{week.graded_at ? `${hit}/${week.picks.length} 的中` : "くわしく"} ›</span>
        </div>
        <div className="flex gap-2 overflow-x-auto [scrollbar-width:none]">
          {[...week.picks].sort((a, b) => b.confidence - a.confidence).map((p) => (
            <div key={p.ticker} className={`shrink-0 rounded-2xl px-3 py-2 ${p.direction === "up" ? "bg-teal-50" : "bg-rose-50"}`}>
              <div className={`text-sm font-bold ${p.direction === "up" ? "text-teal-700" : "text-rose-700"}`}>
                {p.direction === "up" ? "▲" : "▼"} {p.ticker}{p.result && (p.result.hit ? " ✓" : " ✕")}
              </div>
              <div className="text-[0.65rem] text-amber-500">{"★".repeat(p.confidence)}</div>
            </div>
          ))}
        </div>
      </div>
    </a>
  );
}

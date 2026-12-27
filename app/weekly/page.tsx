"use client";

import { useCallback, useEffect, useState } from "react";
import AppShell from "@/app/_components/AppShell";
import GenerateButton from "@/app/_components/GenerateButton";
import { ChartCard } from "@/app/_components/charts";
import type { AiTier, WeekPick, WeekRecord, WeekStats } from "@/types";

const CONFIDENCE = ["", "自信がない", "少し自信がない", "少し自信がある", "自信がある", "とても自信がある"];

const md = (date: string) => `${Number(date.slice(5, 7))}/${Number(date.slice(8, 10))}`;
const friday = (week: string) => new Date(new Date(week + "T00:00:00Z").getTime() + 4 * 86400000).toISOString().slice(0, 10);
const rate = (hit: number, total: number) => (total ? Math.round((hit / total) * 100) : null);

function Stars({ n }: { n: number }) {
  return (
    <span className="inline-flex items-center gap-1.5">
      <span className="text-sm tracking-tight" aria-label={`5段階中${n}`}>
        <span className="text-amber-400">{"★".repeat(n)}</span>
        <span className="text-slate-200">{"★".repeat(5 - n)}</span>
      </span>
      <span className="text-[0.68rem] text-slate-400">{CONFIDENCE[n]}</span>
    </span>
  );
}

function PickCard({ p }: { p: WeekPick }) {
  const up = p.direction === "up";
  const r = p.result;
  return (
    <article className="sn-card p-4">
      <div className="flex items-center justify-between gap-3">
        <div className="flex items-center gap-3 min-w-0">
          <span className={`w-11 h-11 shrink-0 rounded-2xl grid place-items-center text-lg ${up ? "bg-teal-50 text-teal-600" : "bg-rose-50 text-rose-600"}`}>
            {up ? "▲" : "▼"}
          </span>
          <div className="min-w-0">
            <div className="font-bold text-base">{p.ticker} <span className={`text-xs font-semibold ${up ? "text-teal-600" : "text-rose-600"}`}>{up ? "上昇" : "下落"}予測</span></div>
            <Stars n={p.confidence} />
          </div>
        </div>
        {r && (
          <div className="text-right shrink-0">
            <span className={`inline-block px-2.5 py-1 rounded-full text-xs font-bold ${r.hit ? "bg-teal-600 text-white" : "bg-slate-200 text-slate-600"}`}>
              {r.hit ? "的中" : "外れ"}
            </span>
            <div className={`num text-sm font-semibold mt-1 ${r.return_pct >= 0 ? "text-teal-600" : "text-rose-600"}`}>
              {r.return_pct >= 0 ? "+" : ""}{r.return_pct.toFixed(2)}%
            </div>
          </div>
        )}
      </div>
      <p className="text-sm text-slate-600 leading-relaxed mt-3">{p.rationale}</p>
      {r?.review ? (
        <p className="text-xs text-slate-500 leading-relaxed mt-2 bg-slate-50 rounded-xl px-3 py-2"><b>振り返り</b>　{r.review}</p>
      ) : (
        <p className="text-xs text-slate-400 leading-relaxed mt-2">外れる条件: {p.risk}</p>
      )}
      <p className="text-[0.68rem] text-slate-300 mt-2 num">基準値 {p.baseline.toLocaleString()}（{md(p.baseline_date)}）{r && ` → ${r.close.toLocaleString()}（${md(r.close_date)}）`}</p>
    </article>
  );
}

function WeekBlock({ w, open }: { w: WeekRecord; open: boolean }) {
  const hit = w.picks.filter((p) => p.result?.hit).length;
  return (
    <details open={open} className="group">
      <summary className="list-none cursor-pointer flex items-center justify-between px-1 py-2">
        <span className="font-bold">{md(w.week)}〜{md(friday(w.week))} の週</span>
        <span className="text-xs font-semibold px-3 py-1 rounded-full bg-white text-slate-500 shadow-sm">
          {w.graded_at ? `${hit}/${w.picks.length} 的中` : "答え合わせ待ち"}
        </span>
      </summary>
      <div className="space-y-3 mt-1">
        <div className="sn-card p-4 text-sm text-slate-600 leading-relaxed">
          <div className="sn-label mb-1">今週の相場観{w.late && "（週の途中で作成。基準値は作成時点）"}</div>
          {w.market_view}
          {w.lesson && <p className="mt-3 pt-3 border-t border-slate-100"><b className="text-[#008b8b]">次への教訓</b>　{w.lesson}</p>}
        </div>
        <div className="grid gap-3 lg:grid-cols-2">
          {[...w.picks].sort((a, b) => b.confidence - a.confidence).map((p) => <PickCard key={p.ticker} p={p} />)}
        </div>
      </div>
    </details>
  );
}

export default function WeeklyPage() {
  const [weeks, setWeeks] = useState<WeekRecord[]>([]);
  const [stats, setStats] = useState<WeekStats | null>(null);
  const [target, setTarget] = useState("");
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const data = await (await fetch("/api/weekly")).json() as { weeks?: WeekRecord[]; stats?: WeekStats; target_week?: string; error?: string };
      if (data.error) throw new Error(data.error);
      setWeeks(data.weeks ?? []);
      setStats(data.stats ?? null);
      setTarget(data.target_week ?? "");
    } catch (err) {
      setError(err instanceof Error ? err.message : "取得に失敗しました");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { void load(); }, [load]);

  const create = async (tier: AiTier) => {
    setBusy(true);
    setError(null);
    try {
      const data = await (await fetch("/api/weekly", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ tier }) })).json() as { error?: string };
      if (data.error) throw new Error(data.error);
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : "作成に失敗しました");
    } finally {
      setBusy(false);
    }
  };

  const missing = !loading && target && !weeks.some((w) => w.week === target);
  const overall = stats ? rate(stats.hit, stats.total) : null;

  return (
    <AppShell
      active="/weekly"
      title="週間予測"
      actions={missing ? <GenerateButton label="予測を作成" busyLabel="分析中…" busy={busy} onSelect={(t) => void create(t)} /> : null}
    >
      <div className="max-w-5xl mx-auto px-4 space-y-5">
        {error && <div className="rounded-2xl bg-rose-50 text-rose-700 text-sm px-4 py-3">{error}</div>}
        {busy && <div className="sn-card p-4 text-sm text-slate-500 sn-pulse">市場データと材料を分析しています（1〜3分かかります）</div>}
        {loading ? (
          <p className="text-center text-slate-400 text-sm py-20 sn-pulse">読み込み中…</p>
        ) : (
          <div className="space-y-5 page-enter">
            <div className="sn-hero p-6">
              <div className="sn-label">これまでの的中率</div>
              <div className="num text-5xl font-bold mt-1">{overall === null ? "—" : `${overall}%`}</div>
              <p className="text-sm text-slate-400 mt-1">
                {stats?.total ? `${stats.total}件中 ${stats.hit}件が的中` : "最初の答え合わせは、予測した週の土曜の朝（米国の金曜終値の確定後）です"}
              </p>
            </div>

            {!!stats?.total && (
              <ChartCard title="自信度ごとの的中率" note="★が多いほど当たっていれば、自信の付け方が正しい状態です">
                <div className="space-y-2">
                  {stats.byStars.map((b) => (
                    <div key={b.stars} className="grid grid-cols-[5.5rem_1fr_5rem] items-center gap-2 text-xs">
                      <span className="text-amber-400">{"★".repeat(b.stars)}</span>
                      <div className="h-2.5 rounded-full bg-slate-100 overflow-hidden"><div className="h-full rounded-full bg-teal-600" style={{ width: `${rate(b.hit, b.total) ?? 0}%` }} /></div>
                      <span className="num text-right text-slate-500">{b.total ? `${rate(b.hit, b.total)}% (${b.hit}/${b.total})` : "—"}</span>
                    </div>
                  ))}
                </div>
              </ChartCard>
            )}

            {weeks.length === 0 && !busy && (
              <div className="sn-card p-8 text-center text-sm text-slate-500">
                まだ予測がありません。毎週月曜の朝7時に自動で作成します。右上のボタンで今すぐ作ることもできます。
              </div>
            )}
            {weeks.map((w, i) => <WeekBlock key={w.week} w={w} open={i === 0} />)}

            <p className="text-xs text-slate-400 leading-relaxed px-1">
              1週間の値動きの方向は、ほぼ五分五分に近いものです。予測は参考情報として扱い、売買の根拠はレポートの環境分析と合わせて判断してください。
            </p>
          </div>
        )}
      </div>
    </AppShell>
  );
}

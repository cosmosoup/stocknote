"use client";

import { useCallback, useEffect, useState } from "react";
import { useParams } from "next/navigation";
import AppShell from "@/app/_components/AppShell";
import GenerateButton from "@/app/_components/GenerateButton";
import { ChartCard, LineChart, BarChart, HBars, StackedShare, Heatmap, PALETTE } from "@/app/_components/charts";
import type { AiTier, AnnualReport } from "@/types";

const sign = (v: number, d = 1) => `${v >= 0 ? "+" : ""}${v.toFixed(d)}%`;
const md = (date: string) => `${Number(date.slice(5, 7))}/${Number(date.slice(8, 10))}`;
const mon = (m: string) => `${Number(m.slice(5))}月`;

function Kpi({ label, value, sub, tone }: { label: string; value: string; sub: string; tone?: number }) {
  return (
    <div className="sn-card p-4">
      <div className="text-xs text-slate-400">{label}</div>
      <div className={`num text-2xl font-bold mt-1 ${tone === undefined ? "" : tone >= 0 ? "text-teal-600" : "text-rose-600"}`}>{value}</div>
      <div className="text-xs text-slate-400 mt-0.5 num">{sub}</div>
    </div>
  );
}

export default function AnnualPage() {
  const { year } = useParams<{ year: string }>();
  const [report, setReport] = useState<AnnualReport | null>(null);
  const [html, setHtml] = useState("");
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const data = await (await fetch(`/api/annual?year=${year}`)).json() as { report?: AnnualReport | null; analysis_html?: string; error?: string };
      if (data.error) throw new Error(data.error);
      setReport(data.report ?? null);
      setHtml(data.analysis_html ?? "");
    } catch (err) {
      setError(err instanceof Error ? err.message : "取得に失敗しました");
    } finally {
      setLoading(false);
    }
  }, [year]);

  useEffect(() => { void load(); }, [load]);

  const generate = async (tier: AiTier) => {
    setBusy(true);
    setError(null);
    try {
      const res = await fetch("/api/annual", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ year: Number(year), tier }) });
      const data = await res.json() as { error?: string };
      if (data.error) throw new Error(data.error);
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : "作成に失敗しました");
    } finally {
      setBusy(false);
    }
  };

  const s = report?.stats;
  const tickers = s ? s.contributions.map((c) => c.ticker) : [];
  const last = s?.assets[s.assets.length - 1];

  return (
    <AppShell
      active="/history"
      back="/history"
      title={`${year}年の総括`}
      actions={<GenerateButton label={report ? "更新" : "作成する"} busyLabel="作成中…" busy={busy} onSelect={(t) => void generate(t)} />}
    >
      <div className="max-w-5xl mx-auto px-4 space-y-4">
        {error && <div className="rounded-2xl bg-rose-50 text-rose-700 text-sm px-4 py-3">{error}</div>}
        {busy && <div className="sn-card p-4 text-sm text-slate-500 sn-pulse">1年分の記録を集計して分析しています（2〜4分かかります）</div>}
        {loading && <p className="text-center text-slate-400 text-sm py-20 sn-pulse">読み込み中…</p>}
        {!loading && !report && !busy && (
          <div className="sn-card p-8 text-center text-sm text-slate-500">この年の総括はまだありません。右上の「作成する」で作れます。</div>
        )}

        {report && s && (
          <div className="space-y-4 page-enter">
            <div className="sn-hero p-6">
              <div className="sn-label">{report.partial ? `暫定版 ${md(s.to)}時点` : "確定版"}　{md(s.from)}〜{md(s.to)}</div>
              <div className="num text-5xl font-bold mt-2">{sign(s.port_return)}</div>
              <p className="text-sm text-slate-300 mt-1 num">S&P500 {sign(s.sp_return)}　差 <b className={s.port_return >= s.sp_return ? "text-teal-300" : "text-rose-300"}>{sign(s.port_return - s.sp_return)}</b></p>
              <p className="text-[0.68rem] text-slate-500 mt-3">株式部分の日次騰落を連結した成績（現金と入出金は含みません）</p>
            </div>

            <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
              <Kpi label="最大下落率" value={sign(s.max_dd)} sub={`S&P500 ${sign(s.sp_max_dd)}`} />
              <Kpi label="値動きの大きさ(年率)" value={`${s.vol.toFixed(1)}%`} sub={`S&P500 ${s.sp_vol.toFixed(1)}%`} />
              <Kpi label="市場への連動(β)" value={s.beta.toFixed(2)} sub="1.0で指数と同じ" />
              <Kpi label="上昇した日の割合" value={`${s.win_rate.toFixed(0)}%`} sub={`${s.sessions}営業日`} />
            </div>

            <ChartCard title="累積リターン" note="グラフをなぞると、その日の値を確認できます">
              <LineChart labels={s.series.map((p) => md(p.date))} series={[
                { name: "ポートフォリオ", color: PALETTE[0], values: s.series.map((p) => p.port), area: true },
                { name: "S&P500", color: "#94a3b8", values: s.series.map((p) => p.sp), dash: true },
              ]} height={260} />
            </ChartCard>

            <div className="grid gap-4 lg:grid-cols-2">
              <ChartCard title="月ごとの成績">
                <BarChart labels={s.monthly.map((m) => mon(m.month))} series={[
                  { name: "ポートフォリオ", color: PALETTE[0], values: s.monthly.map((m) => m.port) },
                  { name: "S&P500", color: "#cbd5e1", values: s.monthly.map((m) => m.sp) },
                ]} />
              </ChartCard>
              <ChartCard title="高値からの下落" note="0に近いほど高値圏。深いところが苦しかった時期です">
                <LineChart labels={s.series.map((p) => md(p.date))} series={[{ name: "下落率", color: "#e11d48", values: s.series.map((p) => p.dd), area: true }]} />
              </ChartCard>
            </div>

            <ChartCard title="日々の値動きカレンダー" note="緑が上昇、赤が下落。濃いほど大きな値動きです">
              <Heatmap days={s.daily} />
              <div className="grid sm:grid-cols-2 gap-4 mt-4 text-xs">
                {([["良かった日", s.best], ["悪かった日", s.worst]] as const).map(([label, list]) => (
                  <div key={label}>
                    <div className="font-bold mb-1">{label}</div>
                    {list.map((d) => (
                      <div key={d.date} className="flex justify-between py-1 border-b border-slate-100 num">
                        <span className="text-slate-500">{md(d.date)}</span>
                        <span><b className={d.pct >= 0 ? "text-teal-600" : "text-rose-600"}>{sign(d.pct, 2)}</b><span className="text-slate-400">　S&P {sign(d.sp, 2)}</span></span>
                      </div>
                    ))}
                  </div>
                ))}
              </div>
            </ChartCard>

            <div className="grid gap-4 lg:grid-cols-2">
              <ChartCard title="銘柄ごとの貢献" note="構成比×日々の値動きの合計（概算）">
                <HBars items={s.contributions.map((c) => ({ label: c.ticker, value: c.points }))} />
              </ChartCard>
              <ChartCard title="構成比の移り変わり" note="各月末の時点">
                <StackedShare keys={[...tickers, "現金"]} rows={s.allocation.map((a) => ({ label: mon(a.month), values: { ...a.weights, 現金: a.cash } }))} />
              </ChartCard>
            </div>

            {s.assets.length > 1 && (
              <ChartCard title="総資産の推移" note={last ? `直近 ${Math.round(last.total_jpy / 10000).toLocaleString()}万円` : undefined}>
                <LineChart unit="万" zero={false} labels={s.assets.map((a) => md(a.date))} series={[
                  { name: "総資産", color: PALETTE[1], values: s.assets.map((a) => Math.round(a.total_jpy / 10000)), area: true },
                  { name: "株式", color: PALETTE[0], values: s.assets.map((a) => Math.round(a.stocks_jpy / 10000)) },
                ]} />
              </ChartCard>
            )}

            <div className="grid gap-4 sm:grid-cols-3">
              {([["米10年金利", "tnx", "%"], ["USD/JPY", "usdjpy", "円"], ["原油(WTI)", "oil", ""]] as const).map(([title, key, unit]) => (
                <ChartCard key={key} title={title} note="月末値">
                  <LineChart height={140} zero={false} unit={unit} labels={s.monthly.map((m) => mon(m.month))} series={[{ name: title, color: PALETTE[1], values: s.monthly.map((m) => m[key]) }]} />
                </ChartCard>
              ))}
            </div>

            {s.predictions.total > 0 && (
              <ChartCard title="週間予測の的中率" note={`通算 ${s.predictions.hit}/${s.predictions.total}`}>
                <BarChart labels={s.predictions.weeks.map((w) => md(w.week))} series={[{ name: "的中率", color: PALETTE[0], values: s.predictions.weeks.map((w) => (w.hit / w.total) * 100) }]} />
              </ChartCard>
            )}

            <section className="sn-card p-6">
              <div className="sn-label mb-3">AIによる振り返り{report.tier && `（${report.tier === "deep" ? "じっくり" : "軽め"}）`}</div>
              <div className="sn-prose" dangerouslySetInnerHTML={{ __html: html }} />
            </section>
          </div>
        )}
      </div>
    </AppShell>
  );
}

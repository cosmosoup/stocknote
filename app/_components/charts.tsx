"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";

/** 依存ライブラリなしのSVGグラフ。実際の表示幅で描くので、スマホでも文字が潰れない */

export const PALETTE = ["#0d9488", "#6366f1", "#f59e0b", "#ec4899", "#0ea5e9", "#84cc16", "#f97316", "#8b5cf6", "#14b8a6", "#64748b"];
const UP = "#0d9488";
const DOWN = "#e11d48";

function useWidth() {
  const ref = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(0);
  useEffect(() => {
    if (!ref.current) return;
    const ro = new ResizeObserver(([e]) => setWidth(e.contentRect.width));
    ro.observe(ref.current);
    return () => ro.disconnect();
  }, []);
  return { ref, width };
}

function ticks(min: number, max: number, n = 4): number[] {
  const span = max - min || 1;
  const raw = span / n;
  const mag = 10 ** Math.floor(Math.log10(raw));
  const step = [1, 2, 2.5, 5, 10].map((m) => m * mag).find((s) => s >= raw)!;
  const out: number[] = [];
  for (let v = Math.ceil(min / step) * step; v <= max + step * 1e-6; v += step) out.push(Math.round(v * 1e6) / 1e6);
  return out;
}

export function ChartCard({ title, note, children }: { title: string; note?: string; children: ReactNode }) {
  return (
    <section className="sn-card p-5 min-w-0">
      <h3 className="text-sm font-bold">{title}</h3>
      {note && <p className="text-xs text-slate-400 mt-0.5">{note}</p>}
      <div className="mt-3">{children}</div>
    </section>
  );
}

export function Legend({ items }: { items: { name: string; color: string }[] }) {
  return (
    <div className="flex flex-wrap gap-x-4 gap-y-1 mb-2">
      {items.map((i) => (
        <span key={i.name} className="flex items-center gap-1.5 text-xs text-slate-500">
          <span className="w-2.5 h-2.5 rounded-full" style={{ background: i.color }} />
          {i.name}
        </span>
      ))}
    </div>
  );
}

interface Series { name: string; color: string; values: number[]; area?: boolean; dash?: boolean }

export function LineChart({ labels, series, height = 220, unit = "%", zero = true }: {
  labels: string[]; series: Series[]; height?: number; unit?: string; zero?: boolean;
}) {
  const { ref, width } = useWidth();
  const [hover, setHover] = useState<number | null>(null);
  const all = series.flatMap((s) => s.values).concat(zero ? [0] : []);
  const min = Math.min(...all), max = Math.max(...all);
  const L = 44, R = 8, T = 8, B = 22;
  const x = (i: number) => L + (i / Math.max(1, labels.length - 1)) * (width - L - R);
  const y = (v: number) => T + (1 - (v - min) / (max - min || 1)) * (height - T - B);
  const every = Math.max(1, Math.ceil(labels.length / Math.max(2, Math.floor(width / 80))));

  const move = (clientX: number, el: SVGElement) => {
    const px = clientX - el.getBoundingClientRect().left;
    setHover(Math.max(0, Math.min(labels.length - 1, Math.round(((px - L) / (width - L - R)) * (labels.length - 1)))));
  };

  return (
    <div ref={ref}>
      <Legend items={series} />
      {width > 0 && labels.length > 0 && (
        <svg width={width} height={height} className="touch-pan-y"
          onPointerMove={(e) => move(e.clientX, e.currentTarget)}
          onPointerDown={(e) => move(e.clientX, e.currentTarget)}
          onPointerLeave={() => setHover(null)}>
          {ticks(min, max).map((t) => (
            <g key={t}>
              <line x1={L} x2={width - R} y1={y(t)} y2={y(t)} stroke={t === 0 && zero ? "#cbd5e1" : "#eef2f6"} />
              <text x={L - 6} y={y(t) + 4} textAnchor="end" fontSize="10" fill="#94a3b8">{t.toLocaleString()}{unit}</text>
            </g>
          ))}
          {labels.map((l, i) => (i % every === 0 ? <text key={i} x={x(i)} y={height - 6} textAnchor="middle" fontSize="10" fill="#94a3b8">{l}</text> : null))}
          {series.map((s) => {
            const line = s.values.map((v, i) => `${i ? "L" : "M"}${x(i).toFixed(1)},${y(v).toFixed(1)}`).join("");
            const base = y(Math.max(min, Math.min(max, 0)));
            return (
              <g key={s.name}>
                {s.area && <path d={`${line}L${x(s.values.length - 1)},${base}L${x(0)},${base}Z`} fill={s.color} opacity="0.1" />}
                <path d={line} fill="none" stroke={s.color} strokeWidth="2" strokeLinejoin="round" strokeDasharray={s.dash ? "5 4" : undefined} />
              </g>
            );
          })}
          {hover !== null && (
            <g>
              <line x1={x(hover)} x2={x(hover)} y1={T} y2={height - B} stroke="#94a3b8" strokeDasharray="3 3" />
              {series.map((s) => <circle key={s.name} cx={x(hover)} cy={y(s.values[hover])} r="3.5" fill="#fff" stroke={s.color} strokeWidth="2" />)}
            </g>
          )}
        </svg>
      )}
      <p className="text-xs text-slate-500 h-4 num">
        {hover !== null && `${labels[hover]}　${series.map((s) => `${s.name} ${s.values[hover].toLocaleString("ja-JP", { maximumFractionDigits: 1 })}${unit}`).join("　")}`}
      </p>
    </div>
  );
}

export function BarChart({ labels, series, height = 210, unit = "%" }: {
  labels: string[]; series: { name: string; color: string; values: number[] }[]; height?: number; unit?: string;
}) {
  const { ref, width } = useWidth();
  const all = series.flatMap((s) => s.values).concat(0);
  const min = Math.min(...all), max = Math.max(...all);
  const L = 40, T = 8, B = 22;
  const y = (v: number) => T + (1 - (v - min) / (max - min || 1)) * (height - T - B);
  const band = (width - L) / Math.max(1, labels.length);
  const bw = Math.min(16, (band * 0.7) / series.length);

  return (
    <div ref={ref}>
      <Legend items={series} />
      {width > 0 && (
        <svg width={width} height={height}>
          {ticks(min, max).map((t) => (
            <g key={t}>
              <line x1={L} x2={width} y1={y(t)} y2={y(t)} stroke={t === 0 ? "#cbd5e1" : "#eef2f6"} />
              <text x={L - 6} y={y(t) + 4} textAnchor="end" fontSize="10" fill="#94a3b8">{t}{unit}</text>
            </g>
          ))}
          {labels.map((l, i) => (
            <g key={l}>
              {series.map((s, k) => {
                const v = s.values[i];
                return (
                  <rect key={s.name} x={L + i * band + (band - bw * series.length) / 2 + k * bw} y={Math.min(y(v), y(0))}
                    width={Math.max(2, bw - 1.5)} height={Math.max(1, Math.abs(y(v) - y(0)))} rx="3" fill={s.color}>
                    <title>{`${l} ${s.name} ${v.toFixed(2)}${unit}`}</title>
                  </rect>
                );
              })}
              <text x={L + i * band + band / 2} y={height - 6} textAnchor="middle" fontSize="10" fill="#94a3b8">{l}</text>
            </g>
          ))}
        </svg>
      )}
    </div>
  );
}

export function HBars({ items, unit = "pt" }: { items: { label: string; value: number; note?: string }[]; unit?: string }) {
  const max = Math.max(...items.map((i) => Math.abs(i.value)), 0.0001);
  return (
    <div className="space-y-2">
      {items.map((i) => (
        <div key={i.label} className="grid grid-cols-[4rem_1fr_5rem] items-center gap-2">
          <span className="text-xs font-semibold truncate">{i.label}</span>
          <div className="h-2.5 rounded-full bg-slate-100 overflow-hidden">
            <div className="h-full rounded-full" style={{ width: `${(Math.abs(i.value) / max) * 100}%`, background: i.value >= 0 ? UP : DOWN }} />
          </div>
          <span className="text-xs text-right num" style={{ color: i.value >= 0 ? UP : DOWN }}>
            {i.value >= 0 ? "+" : ""}{i.value.toFixed(2)}{unit}
          </span>
        </div>
      ))}
    </div>
  );
}

/** 100%積み上げ（月末の構成比の推移） */
export function StackedShare({ rows, keys }: { rows: { label: string; values: Record<string, number> }[]; keys: string[] }) {
  const color = (k: string, i: number) => (k === "現金" ? "#cbd5e1" : PALETTE[i % PALETTE.length]);
  return (
    <div>
      <Legend items={keys.map((k, i) => ({ name: k, color: color(k, i) }))} />
      <div className="space-y-1.5">
        {rows.map((r) => (
          <div key={r.label} className="grid grid-cols-[2.5rem_1fr] items-center gap-2">
            <span className="text-[0.65rem] text-slate-400">{r.label}</span>
            <div className="flex h-4 rounded-full overflow-hidden bg-slate-100">
              {keys.map((k, i) => (r.values[k] ? <div key={k} style={{ width: `${r.values[k]}%`, background: color(k, i) }} title={`${k} ${r.values[k].toFixed(1)}%`} /> : null))}
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}

/** 日次騰落のカレンダーヒートマップ（週を列、曜日を行） */
export function Heatmap({ days }: { days: { date: string; pct: number }[] }) {
  if (days.length === 0) return null;
  const byDate = new Map(days.map((d) => [d.date, d.pct]));
  const start = new Date(days[0].date + "T00:00:00Z");
  start.setUTCDate(start.getUTCDate() - ((start.getUTCDay() + 6) % 7));
  const end = new Date(days[days.length - 1].date + "T00:00:00Z");
  const weeks: string[][] = [];
  for (const d = new Date(start); d <= end; d.setUTCDate(d.getUTCDate() + 7)) {
    weeks.push(Array.from({ length: 6 }, (_, i) => new Date(d.getTime() + i * 86400000).toISOString().slice(0, 10)));
  }
  const fill = (v: number | undefined) =>
    v === undefined ? "#f1f5f9" : v >= 2 ? "#0f766e" : v >= 0.7 ? "#14b8a6" : v >= 0 ? "#99f6e4" : v >= -0.7 ? "#fecdd3" : v >= -2 ? "#fb7185" : "#be123c";
  return (
    <div className="overflow-x-auto pb-1">
      <div className="flex gap-[3px] w-max">
        {weeks.map((w) => (
          <div key={w[0]} className="flex flex-col gap-[3px]">
            {w.map((date) => (
              <div key={date} className="w-3 h-3 rounded-[3px]" style={{ background: fill(byDate.get(date)) }}
                title={byDate.has(date) ? `${date} ${byDate.get(date)!.toFixed(2)}%` : date} />
            ))}
          </div>
        ))}
      </div>
    </div>
  );
}

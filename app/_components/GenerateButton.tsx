"use client";

import { useState } from "react";
import { createPortal } from "react-dom";
import { primaryButton } from "./AppShell";
import type { AiTier } from "@/types";

const CHOICES: { tier: AiTier; name: string; model: string; note: string }[] = [
  { tier: "light", name: "軽め", model: "Sonnet", note: "ふだん用。費用は約半分" },
  { tier: "deep", name: "じっくり", model: "Opus", note: "難しい局面の判断に" },
];

/** 押すと使うAIを選んでから生成するボタン */
export default function GenerateButton({ label, busyLabel, busy, onSelect, className = primaryButton }: {
  label: string; busyLabel: string; busy: boolean; onSelect: (tier: AiTier) => void; className?: string;
}) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button onClick={() => setOpen(true)} disabled={busy} className={className}>{busy ? busyLabel : label}</button>
      {open && createPortal(
        <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-slate-900/40 p-3" onClick={() => setOpen(false)}>
          <div className="w-full max-w-sm bg-white rounded-2xl p-4 space-y-2 page-enter" onClick={(e) => e.stopPropagation()}>
            <p className="text-sm font-bold px-1">どのAIで作りますか</p>
            {CHOICES.map((c) => (
              <button key={c.tier} onClick={() => { setOpen(false); onSelect(c.tier); }}
                className="w-full text-left rounded-xl border border-slate-200 px-4 py-3 hover:bg-slate-50">
                <span className="font-bold text-sm">{c.name}</span>
                <span className="ml-2 text-xs text-slate-400">{c.model}</span>
                <span className="block text-xs text-slate-500 mt-0.5">{c.note}</span>
              </button>
            ))}
            <button onClick={() => setOpen(false)} className="w-full text-sm text-slate-400 py-2">やめる</button>
          </div>
        </div>,
        document.body
      )}
    </>
  );
}

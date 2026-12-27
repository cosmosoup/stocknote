"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import type { ReactNode } from "react";

const icon = (d: ReactNode) => (
  <svg width="21" height="21" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    {d}
  </svg>
);

const ICONS = {
  home: icon(<><path d="M3 10.5 12 3l9 7.5V20a1 1 0 0 1-1 1h-5v-6H9v6H4a1 1 0 0 1-1-1z" /></>),
  market: icon(<polyline points="22 12 18 12 15 21 9 3 6 12 2 12" />),
  weekly: icon(<><circle cx="12" cy="12" r="9" /><circle cx="12" cy="12" r="4.5" /><circle cx="12" cy="12" r="0.6" /></>),
  history: icon(<><rect x="4" y="3" width="16" height="18" rx="2.5" /><path d="M8 8h8M8 12h8M8 16h5" /></>),
  assets: icon(<><path d="M12 3a9 9 0 1 0 9 9h-9z" /><path d="M16 3.6A9 9 0 0 1 20.4 8H16z" /></>),
  settings: icon(<><path d="M4 7h10M18 7h2M4 17h2M10 17h10" /><circle cx="16" cy="7" r="2" /><circle cx="8" cy="17" r="2" /></>),
  logout: icon(<><path d="M9 4H5a1 1 0 0 0-1 1v14a1 1 0 0 0 1 1h4" /><path d="m15 8 4 4-4 4M19 12H9" /></>),
};

const NAV = [
  { href: "/", label: "ホーム", icon: ICONS.home },
  { href: "/market", label: "市況", icon: ICONS.market },
  { href: "/weekly", label: "週間予測", icon: ICONS.weekly },
  { href: "/history", label: "レポート", icon: ICONS.history },
  { href: "/assets", label: "総資産", icon: ICONS.assets },
  { href: "/portfolio", label: "管理", icon: ICONS.settings },
];

interface Props {
  active: string;
  title: ReactNode;
  /** 戻り先（詳細ページ用） */
  back?: string;
  actions?: ReactNode;
  children: ReactNode;
}

export const primaryButton =
  "px-4 py-2 rounded-full bg-[#0b1220] text-white text-xs font-semibold whitespace-nowrap transition-transform active:scale-95 disabled:bg-slate-200 disabled:text-slate-400 disabled:cursor-not-allowed";

export default function AppShell({ active, title, back, actions, children }: Props) {
  const router = useRouter();
  const logout = async () => {
    await fetch("/api/auth/logout", { method: "POST" });
    router.push("/login");
  };

  return (
    <div className="min-h-screen md:pl-60">
      {/* PC: サイドバー */}
      <aside className="hidden md:flex fixed inset-y-0 left-0 w-60 flex-col bg-white border-r border-slate-900/5 px-4 py-6 z-30">
        <Link href="/" className="px-2 mb-8 block">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src="/logo.png" alt="StockNote" className="h-10 w-auto" />
        </Link>
        <nav className="flex flex-col gap-1">
          {NAV.map((n) => (
            <Link
              key={n.href}
              href={n.href}
              className={`flex items-center gap-3 px-3 py-2.5 rounded-2xl text-sm font-medium transition-colors ${
                active === n.href ? "bg-[#0b1220] text-white" : "text-slate-500 hover:bg-slate-100 hover:text-slate-900"
              }`}
            >
              {n.icon}
              {n.label}
            </Link>
          ))}
        </nav>
        <button onClick={() => void logout()} className="mt-auto flex items-center gap-3 px-3 py-2.5 rounded-2xl text-sm text-slate-400 hover:bg-slate-100 hover:text-slate-700">
          {ICONS.logout}
          ログアウト
        </button>
      </aside>

      {/* ヘッダー */}
      <header className="sticky top-0 z-20 bg-[#f4f5f7]/80 backdrop-blur-xl" style={{ paddingTop: "env(safe-area-inset-top, 0px)" }}>
        <div className="max-w-5xl mx-auto px-4 h-16 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2 min-w-0">
            {back && (
              <Link href={back} aria-label="戻る" className="w-9 h-9 -ml-1 shrink-0 grid place-items-center rounded-full bg-white text-slate-600 shadow-sm text-lg">
                ‹
              </Link>
            )}
            <h1 className="text-xl font-bold tracking-tight truncate">{title}</h1>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            {actions}
            <Link href="/portfolio" aria-label="管理" className="md:hidden w-9 h-9 grid place-items-center rounded-full bg-white text-slate-500 shadow-sm">
              {ICONS.settings}
            </Link>
            <button onClick={() => void logout()} aria-label="ログアウト" className="md:hidden w-9 h-9 grid place-items-center rounded-full bg-white text-slate-400 shadow-sm">
              {ICONS.logout}
            </button>
          </div>
        </div>
      </header>

      <main className="pb-32 md:pb-12">{children}</main>

      {/* スマホ: フローティングタブバー */}
      <nav
        className="md:hidden fixed left-3 right-3 z-40 rounded-[1.75rem] bg-white/85 backdrop-blur-xl border border-slate-900/5 shadow-[0_12px_32px_-12px_rgba(15,23,42,0.35)]"
        style={{ bottom: "max(env(safe-area-inset-bottom, 0px), 12px)" }}
      >
        <div className="grid grid-cols-5 p-1.5">
          {NAV.slice(0, 5).map((n) => (
            <Link
              key={n.href}
              href={n.href}
              className={`flex flex-col items-center justify-center gap-0.5 h-14 rounded-[1.35rem] transition-colors ${
                active === n.href ? "bg-[#0b1220] text-white" : "text-slate-400"
              }`}
            >
              {n.icon}
              <span className="text-[0.6rem] font-semibold">{n.label}</span>
            </Link>
          ))}
        </div>
      </nav>
    </div>
  );
}

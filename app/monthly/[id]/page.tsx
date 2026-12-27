"use client";

import AppShell from "@/app/_components/AppShell";
import { useState, useEffect } from "react";
import { useRouter, useParams } from "next/navigation";
import ReportIframe from "@/app/_components/ReportIframe";

interface MonthlyReportData {
  id: number;
  created_at: string;
  month: string;
  total_pct: number;
  total_jpy: number;
  monthly_pct: number;
  report_html: string;
}

export default function MonthlyDetailPage() {
  const params = useParams();
  const id = params.id as string;

  const [data, setData] = useState<MonthlyReportData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const fetchReport = async () => {
      try {
        const res = await fetch(`/api/monthly/${id}`);
        if (!res.ok) { setError("レポートが見つかりませんでした"); return; }
        const json = await res.json() as MonthlyReportData;
        setData(json);
      } catch {
        setError("読み込みに失敗しました");
      } finally {
        setLoading(false);
      }
    };
    void fetchReport();
  }, [id]);


  const monthLabel = data
    ? (() => {
        try {
          return new Date(data.month + "-01").toLocaleDateString("ja-JP", {
            year: "numeric",
            month: "long",
            timeZone: "Asia/Tokyo",
          });
        } catch {
          return data.month;
        }
      })()
    : null;

  function pctColor(n: number) {
    if (n > 0) return "text-[#008b8b]";
    if (n < 0) return "text-red-600";
    return "text-slate-400";
  }

  return (
    <AppShell active="/history" title="月次レポート" back="/monthly">

      {/* ── コンテンツ ── */}
      {loading && (
        <div className="flex items-center justify-center min-h-96 text-slate-400 text-sm">
          読み込み中...
        </div>
      )}

      {error && (
        <div className="max-w-3xl mx-auto px-4 pt-16 text-center">
          <p className="text-slate-500 text-sm">{error}</p>
          <a href="/monthly" className="mt-4 inline-block text-[#008b8b] text-sm hover:underline">
            ← 月次一覧に戻る
          </a>
        </div>
      )}

      {data && !loading && <ReportIframe html={data.report_html} defaultHeight={1200} sandbox="allow-same-origin allow-scripts" />}
    </AppShell>
  );
}

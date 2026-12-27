"use client";

import AppShell from "@/app/_components/AppShell";
import { useState, useEffect } from "react";
import { useRouter, useParams } from "next/navigation";
import ReportIframe from "@/app/_components/ReportIframe";

interface ReportData {
  id: number;
  created_at: string;
  daily_pct: number;
  total_pct: number;
  total_jpy: number;
  report_html: string;
}

export default function HistoryDetailPage() {
  const params = useParams();
  const id = params.id as string;

  const [data, setData] = useState<ReportData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const fetchReport = async () => {
      try {
        const res = await fetch(`/api/history/${id}`);
        if (!res.ok) { setError("レポートが見つかりませんでした"); return; }
        const json = await res.json() as ReportData;
        setData(json);
      } catch {
        setError("読み込みに失敗しました");
      } finally {
        setLoading(false);
      }
    };
    void fetchReport();
  }, [id]);


  const dateStr = data
    ? new Date(data.created_at).toLocaleDateString("ja-JP", {
        timeZone: "Asia/Tokyo",
        year: "numeric", month: "long", day: "numeric", weekday: "short",
      })
    : null;

  function pctColor(n: number) {
    if (n > 0) return "text-[#008b8b]";
    if (n < 0) return "text-red-600";
    return "text-slate-400";
  }

  return (
    <AppShell active="/history" title={dateStr || "レポート"} back="/history">

      {/* ── コンテンツ ── */}
      {loading && (
        <div className="flex items-center justify-center min-h-96 text-slate-400 text-sm">
          読み込み中...
        </div>
      )}

      {error && (
        <div className="max-w-3xl mx-auto px-4 pt-16 text-center">
          <p className="text-slate-500 text-sm">{error}</p>
          <a href="/history" className="mt-4 inline-block text-[#008b8b] text-sm hover:underline">
            ← 履歴一覧に戻る
          </a>
        </div>
      )}

      {data && !loading && <ReportIframe html={data.report_html} defaultHeight={1200} />}
    </AppShell>
  );
}

"use client";

import { useEffect, useRef, useState } from "react";
import { REPORT_THEME_CSS } from "@/lib/reportTheme";

// テーブル横スクロール用スタイル（旧レポートにも動的注入）
const TABLE_FIX_CSS = `
.rpt-tbl-wrap {
  overflow-x: auto !important;
  -webkit-overflow-scrolling: touch;
  margin: 12px 0;
  border-radius: 14px;
  border: 1px solid #e2e8f0;
}
.rpt-tbl-wrap table {
  margin: 0 !important;
  border-radius: 0 !important;
  overflow: visible !important;
  border: none !important;
  min-width: 520px;
  font-size: 0.82rem;
}
.rpt-tbl-wrap table th {
  white-space: nowrap;
  background: #f8fafc;
  font-size: 0.8rem;
  font-weight: 600;
  color: #64748b;
}
.rpt-tbl-wrap table td {
  white-space: normal;
  color: #475569;
  border-bottom: 1px solid #f1f5f9;
}
`;

function applyStyles(doc: Document) {
  if (!doc.getElementById("__sn_theme")) {
    const style = doc.createElement("style");
    style.id = "__sn_theme";
    style.textContent = TABLE_FIX_CSS + REPORT_THEME_CSS;
    (doc.head ?? doc.body).appendChild(style);
  }

  doc.querySelectorAll(".report table").forEach((table) => {
    if (table.parentElement?.classList.contains("rpt-tbl-wrap")) return;
    const wrap = doc.createElement("div");
    wrap.className = "rpt-tbl-wrap";
    table.parentNode!.insertBefore(wrap, table);
    wrap.appendChild(table);
  });
}

/** AI分析の長文を、見出しごとの開閉カードにする。売買判断は先頭に移して開いておく */
function toCards(doc: Document) {
  const report = doc.querySelector<HTMLElement>(".report:not(.topics-section)");
  if (!report || report.dataset.cards) return;
  // children だとタグに囲まれていない文章が取り残されるため、childNodes を使う
  const nodes = Array.from(report.childNodes);
  if (nodes.filter((n) => n.nodeName === "H2").length < 3) return;
  report.dataset.cards = "1";

  const cards: HTMLDetailsElement[] = [];
  let body: HTMLElement | null = null;
  for (const node of nodes) {
    if (node.nodeName === "H2") {
      const card = doc.createElement("details");
      card.className = "sn-acc";
      const summary = doc.createElement("summary");
      summary.textContent = node.textContent;
      body = doc.createElement("div");
      body.className = "sn-acc-body";
      card.append(summary, body);
      cards.push(card);
      report.removeChild(node);
    } else if (body) {
      body.appendChild(node);
    }
  }
  const key = cards.find((c) => /売買判断|アクション/.test(c.querySelector("summary")?.textContent ?? ""));
  if (key) {
    key.open = true;
    key.classList.add("sn-key");
  } else {
    cards[0].open = true;
  }
  for (const card of key ? [key, ...cards.filter((c) => c !== key)] : cards) report.appendChild(card);
  report.closest(".section")?.classList.add("sn-plain");
}

interface Props {
  html: string;
  defaultHeight?: number;
  sandbox?: string;
}

export default function ReportIframe({
  html,
  defaultHeight = 1000,
  sandbox = "allow-same-origin allow-scripts",
}: Props) {
  const [height, setHeight] = useState(defaultHeight);
  const observer = useRef<ResizeObserver | null>(null);

  useEffect(() => () => observer.current?.disconnect(), []);

  return (
    <iframe
      srcDoc={html}
      sandbox={sandbox}
      style={{ width: "100%", height, border: "none", display: "block" }}
      onLoad={(e) => {
        const doc = e.currentTarget.contentDocument;
        if (!doc?.body) return;
        applyStyles(doc);
        toCards(doc);
        const fit = () => setHeight(doc.body.offsetHeight + 8);
        observer.current?.disconnect();
        observer.current = new ResizeObserver(fit);
        observer.current.observe(doc.body);
        fit();
      }}
      title="StockNote Report"
    />
  );
}

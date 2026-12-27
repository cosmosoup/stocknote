/**
 * レポートHTMLの見た目を上書きするテーマ。
 * 新規レポート(lib/html.ts)に埋め込むほか、保存済みの過去レポートにも表示時に注入する。
 */
export const REPORT_THEME_CSS = `
  body { background: #f4f5f7; font-family: Inter, 'Noto Sans JP', 'Hiragino Sans', 'Yu Gothic UI', sans-serif; font-feature-settings: "palt"; }
  .container { max-width: 880px; padding: 20px 16px 40px; }
  .header {
    border-radius: 28px; padding: 26px 26px 24px; margin-bottom: 16px;
    background: radial-gradient(120% 140% at 100% 0%, rgba(20,184,166,.38), transparent 55%), radial-gradient(100% 120% at 0% 100%, rgba(99,102,241,.28), transparent 60%), #0b1220;
    box-shadow: 0 24px 48px -26px rgba(11,18,32,.6);
  }
  .header-brand { font-weight: 600; font-size: .95rem; }
  .hero-value { font-size: 1.9rem; font-variant-numeric: tabular-nums; }
  .hero-item { border-left-color: rgba(255,255,255,.12); }
  .section { border: 1px solid rgba(15,23,42,.05); border-radius: 22px; padding: 20px; margin-bottom: 14px; box-shadow: 0 1px 2px rgba(15,23,42,.04), 0 14px 34px -20px rgba(15,23,42,.2); }
  .section-title { font-size: .95rem; letter-spacing: 0; text-transform: none; color: #0b1220; font-weight: 700; margin-bottom: 14px; }
  .section-title::after { display: none; }
  .mkt-card { border: none; background: #f6f7f9; border-radius: 16px; }
  .mkt-value { font-variant-numeric: tabular-nums; }
  th { background: transparent; letter-spacing: .02em; text-transform: none; font-size: .72rem; }
  tbody tr:hover td { background: #f8fafc; }
  .chart-img { border: none; border-radius: 16px; }
  .chart-label { text-transform: none; letter-spacing: 0; font-size: .8rem; color: #64748b; }
  .report h2 { background: none; border-left: none; padding: 0; font-size: 1.05rem; font-weight: 700; margin: 26px 0 10px; }
  .report h3 { color: #0b1220; }
  .report .rpt-tbl-wrap { border-radius: 14px; }

  /* AI分析: セクションごとの開閉カード */
  .section.sn-plain { background: transparent; border: none; box-shadow: none; padding: 0; }
  .section.sn-plain > .section-title { margin: 20px 4px 10px; }
  details.sn-acc { background: #fff; border: 1px solid rgba(15,23,42,.05); border-radius: 20px; margin-bottom: 10px; box-shadow: 0 1px 2px rgba(15,23,42,.04), 0 14px 34px -22px rgba(15,23,42,.2); }
  details.sn-acc > summary { list-style: none; cursor: pointer; padding: 16px 18px; font-weight: 700; font-size: .98rem; color: #0b1220; display: flex; justify-content: space-between; align-items: center; gap: 10px; }
  details.sn-acc > summary::-webkit-details-marker { display: none; }
  details.sn-acc > summary::after { content: ""; width: 8px; height: 8px; border-right: 2px solid #94a3b8; border-bottom: 2px solid #94a3b8; transform: rotate(45deg); transition: transform .2s; flex-shrink: 0; }
  details.sn-acc[open] > summary::after { transform: rotate(225deg); }
  details.sn-acc > .sn-acc-body { padding: 0 18px 8px; }
  details.sn-acc.sn-key { border: 1.5px solid #008b8b; }
  @media (max-width: 600px) {
    .container { padding: 10px 10px 30px; }
    .header { border-radius: 22px; padding: 20px; }
    .hero-value { font-size: 1.35rem; }
    .hero-item:nth-child(1) .hero-value { font-size: 2.2rem; }
    .section { border-radius: 18px; padding: 14px; }
    details.sn-acc > .sn-acc-body { padding: 0 14px 6px; }
  }
`;

/**
 * 値動きのない記録（週末・休場日。前の記録と同じ終値）を除く。
 * 入力の値動きは「前の記録からの実際の変化」(lib/corrections.ts) であること。
 */
export function toSessions<T extends { daily_pct: number; sp500_chg: number }>(rows: T[]): T[] {
  return rows.filter((r) => r.sp500_chg !== 0 || r.daily_pct !== 0);
}

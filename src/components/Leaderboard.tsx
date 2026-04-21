"use client";

import { Pill } from "./Pill";

interface ProviderRow {
  providerId: string;
  score: number;
  stats: {
    totalChecked: number;
    passes: Record<string, number>;
    fails: Record<string, number>;
    nas: Record<string, number>;
    rateLimited: number;
    errored: number;
    strikes: number;
    latencyMsEwma: number;
  };
}

interface ProviderMeta {
  id: string;
  label: string;
  url: string;
  supportsGetBlockReceipts: boolean;
}

export function Leaderboard({
  rows,
  providers,
  windowSize,
}: {
  rows: ProviderRow[];
  providers: ProviderMeta[];
  windowSize: number;
}) {
  const byId = new Map(providers.map((p) => [p.id, p]));
  return (
    <div className="panel p-4">
      <div className="flex items-baseline justify-between mb-3">
        <h2 className="text-sm uppercase tracking-wider muted">Leaderboard</h2>
        <span className="muted text-xs">rolling window: {windowSize} blocks</span>
      </div>
      <table className="w-full text-sm">
        <thead>
          <tr className="muted text-left text-xs uppercase tracking-wider border-b border-[var(--border)]">
            <th className="py-2">Provider</th>
            <th className="py-2 text-right">Score</th>
            <th className="py-2 text-right">Checked</th>
            <th className="py-2 text-right">Strikes</th>
            <th className="py-2 text-right">Rate‑lim</th>
            <th className="py-2 text-right">Errors</th>
            <th className="py-2 text-right">Lat ms</th>
          </tr>
        </thead>
        <tbody>
          {rows.length === 0 && (
            <tr>
              <td colSpan={7} className="py-6 text-center muted">
                waiting for first block…
              </td>
            </tr>
          )}
          {rows.map((r) => {
            const meta = byId.get(r.providerId);
            const scorePct = (r.score * 100).toFixed(1);
            const tone = r.score >= 0.999 ? "ok" : r.score >= 0.9 ? "warn" : "bad";
            return (
              <tr key={r.providerId} className="border-b border-[var(--border)]">
                <td className="py-2">
                  <div className="font-medium">{meta?.label ?? r.providerId}</div>
                  <div className="muted text-[11px]">{meta?.url}</div>
                </td>
                <td className="py-2 text-right">
                  <Pill tone={tone as any}>{scorePct}%</Pill>
                </td>
                <td className="py-2 text-right hex">{r.stats.totalChecked}</td>
                <td className="py-2 text-right hex">{r.stats.strikes}</td>
                <td className="py-2 text-right hex">{r.stats.rateLimited}</td>
                <td className="py-2 text-right hex">{r.stats.errored}</td>
                <td className="py-2 text-right hex">{Math.round(r.stats.latencyMsEwma)}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

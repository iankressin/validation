export interface LogIndexVerdict {
  ok: boolean;
  count: number;
  gaps: number[]; // missing indices in [0, max]
  duplicates: number[];
  max: number;
}

export function verifyLogIndices(logs: { logIndex: number }[]): LogIndexVerdict {
  if (logs.length === 0) {
    return { ok: true, count: 0, gaps: [], duplicates: [], max: -1 };
  }
  const seen = new Set<number>();
  const duplicates: number[] = [];
  let max = -1;
  for (const l of logs) {
    if (seen.has(l.logIndex)) duplicates.push(l.logIndex);
    seen.add(l.logIndex);
    if (l.logIndex > max) max = l.logIndex;
  }
  const gaps: number[] = [];
  for (let i = 0; i <= max; i++) if (!seen.has(i)) gaps.push(i);
  return {
    ok: gaps.length === 0 && duplicates.length === 0 && max + 1 === logs.length,
    count: logs.length,
    gaps,
    duplicates,
    max,
  };
}

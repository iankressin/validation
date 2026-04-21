import type { HexString } from "../chains";

export type CheckKind =
  | "tx-trie"
  | "receipts-trie"
  | "logs-bloom"
  | "log-indices"
  | "parent-chain"
  | "sqd-tx-diff"
  | "sqd-log-diff";

export type CheckResult =
  | { status: "pass" }
  | { status: "fail"; detail: any }
  | { status: "na"; reason: string }
  | { status: "rate-limited" }
  | { status: "error"; error: string };

export interface ProviderBlockVerdict {
  providerId: string;
  label: string;
  blockNumber: number;
  ms: number;
  checks: Record<CheckKind, CheckResult>;
  /** set when fetch failed before any check could run */
  fatal?: { kind: "fetch-error" | "rate-limited"; error?: string };
}

export interface BlockHeaderDigest {
  number: number;
  hash: HexString;
  parentHash: HexString;
  transactionsRoot: HexString;
  receiptsRoot: HexString;
  logsBloom: HexString;
  timestamp: number;
  sqdTxCount: number;
  sqdLogCount: number;
}

export interface BlockSnapshot {
  chain: string;
  header: BlockHeaderDigest;
  providers: ProviderBlockVerdict[];
  forensic?: any; // optional cached detail for drilldown
}

interface ProviderStats {
  totalChecked: number; // blocks considered (not rate-limited / error)
  passes: Record<CheckKind, number>;
  fails: Record<CheckKind, number>;
  nas: Record<CheckKind, number>;
  rateLimited: number;
  errored: number;
  strikes: number; // sum of fails
  latencyMsEwma: number;
}

const CHECK_KINDS: CheckKind[] = [
  "tx-trie",
  "receipts-trie",
  "logs-bloom",
  "log-indices",
  "parent-chain",
  "sqd-tx-diff",
  "sqd-log-diff",
];

function emptyCounters(): Record<CheckKind, number> {
  const o = {} as Record<CheckKind, number>;
  for (const k of CHECK_KINDS) o[k] = 0;
  return o;
}

function emptyStats(): ProviderStats {
  return {
    totalChecked: 0,
    passes: emptyCounters(),
    fails: emptyCounters(),
    nas: emptyCounters(),
    rateLimited: 0,
    errored: 0,
    strikes: 0,
    latencyMsEwma: 0,
  };
}

export class RollingWindow {
  private buffers = new Map<string, BlockSnapshot[]>(); // chain -> snapshots (oldest first)
  private stats = new Map<string, Map<string, ProviderStats>>(); // chain -> provider -> stats
  readonly capacity: number;

  constructor(capacity = 200) {
    this.capacity = capacity;
  }

  push(chain: string, snap: BlockSnapshot): void {
    let buf = this.buffers.get(chain);
    if (!buf) {
      buf = [];
      this.buffers.set(chain, buf);
    }
    buf.push(snap);
    while (buf.length > this.capacity) {
      const old = buf.shift();
      if (old) this.decrement(chain, old);
    }
    for (const pv of snap.providers) this.increment(chain, pv);
  }

  getSnapshots(chain: string): BlockSnapshot[] {
    return this.buffers.get(chain) ?? [];
  }

  getSnapshot(chain: string, blockNumber: number): BlockSnapshot | undefined {
    return this.buffers.get(chain)?.find((s) => s.header.number === blockNumber);
  }

  getLeaderboard(chain: string): Array<{ providerId: string; stats: ProviderStats; score: number }> {
    const map = this.stats.get(chain) ?? new Map<string, ProviderStats>();
    const rows: Array<{ providerId: string; stats: ProviderStats; score: number }> = [];
    for (const [providerId, stats] of map.entries()) {
      const totalPossible = stats.totalChecked * CHECK_KINDS.length;
      const totalNa = Object.values(stats.nas).reduce((a, b) => a + b, 0);
      const totalPass = Object.values(stats.passes).reduce((a, b) => a + b, 0);
      const score = totalPossible - totalNa === 0 ? 1 : totalPass / (totalPossible - totalNa);
      rows.push({ providerId, stats, score });
    }
    return rows.sort((a, b) => b.score - a.score || a.stats.strikes - b.stats.strikes);
  }

  clear(chain: string): void {
    this.buffers.delete(chain);
    this.stats.delete(chain);
  }

  private increment(chain: string, pv: ProviderBlockVerdict): void {
    let chainStats = this.stats.get(chain);
    if (!chainStats) {
      chainStats = new Map();
      this.stats.set(chain, chainStats);
    }
    let s = chainStats.get(pv.providerId);
    if (!s) {
      s = emptyStats();
      chainStats.set(pv.providerId, s);
    }
    s.latencyMsEwma = s.latencyMsEwma === 0 ? pv.ms : s.latencyMsEwma * 0.8 + pv.ms * 0.2;
    if (pv.fatal?.kind === "rate-limited") {
      s.rateLimited++;
      return;
    }
    if (pv.fatal?.kind === "fetch-error") {
      s.errored++;
      return;
    }
    s.totalChecked++;
    for (const k of CHECK_KINDS) {
      const r = pv.checks[k];
      if (!r) continue;
      if (r.status === "pass") s.passes[k]++;
      else if (r.status === "fail") {
        s.fails[k]++;
        s.strikes++;
      } else if (r.status === "na") s.nas[k]++;
    }
  }

  private decrement(chain: string, snap: BlockSnapshot): void {
    const chainStats = this.stats.get(chain);
    if (!chainStats) return;
    for (const pv of snap.providers) {
      const s = chainStats.get(pv.providerId);
      if (!s) continue;
      if (pv.fatal?.kind === "rate-limited") {
        s.rateLimited = Math.max(0, s.rateLimited - 1);
        continue;
      }
      if (pv.fatal?.kind === "fetch-error") {
        s.errored = Math.max(0, s.errored - 1);
        continue;
      }
      s.totalChecked = Math.max(0, s.totalChecked - 1);
      for (const k of CHECK_KINDS) {
        const r = pv.checks[k];
        if (!r) continue;
        if (r.status === "pass") s.passes[k] = Math.max(0, s.passes[k] - 1);
        else if (r.status === "fail") {
          s.fails[k] = Math.max(0, s.fails[k] - 1);
          s.strikes = Math.max(0, s.strikes - 1);
        } else if (r.status === "na") s.nas[k] = Math.max(0, s.nas[k] - 1);
      }
    }
  }
}

// Singleton survives HMR
const g = globalThis as any;
if (!g.__rpcScorecardWindow) g.__rpcScorecardWindow = new RollingWindow(200);
export const window_: RollingWindow = g.__rpcScorecardWindow;

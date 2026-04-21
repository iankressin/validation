"use client";

import Link from "next/link";
import { CheckCell } from "./CheckCell";
import { Pill } from "./Pill";

const CHECKS = [
  { key: "tx-trie", label: "Tx trie", tooltip: "Transactions MPT root rebuilt from RPC's raw transactions and compared to header.transactionsRoot." },
  { key: "receipts-trie", label: "Rcpt trie", tooltip: "Receipts MPT root rebuilt from eth_getBlockReceipts output and compared to header.receiptsRoot." },
  { key: "logs-bloom", label: "Bloom", tooltip: "2048-bit bloom recomputed from the RPC's logs (address + indexed topics) and compared byte-for-byte to header.logsBloom." },
  { key: "log-indices", label: "LogIdx", tooltip: "Log indices flattened over all receipts; checked for continuity 0..N with no gaps." },
  { key: "parent-chain", label: "ParentH", tooltip: "The RPC's parentHash for block n must equal the block n-1 hash previously reported by SQD." },
  { key: "sqd-tx-diff", label: "Tx=SQD", tooltip: "Set of tx hashes returned by the RPC equals the set validated by SQD." },
  { key: "sqd-log-diff", label: "Log=SQD", tooltip: "Set of (txHash, logIndex) tuples returned by the RPC equals the set validated by SQD." },
] as const;

interface ProviderVerdict {
  providerId: string;
  label: string;
  blockNumber: number;
  ms: number;
  checks: Record<string, any>;
  fatal?: { kind: string; error?: string };
}

interface Snapshot {
  chain: string;
  header: {
    number: number;
    hash: string;
    parentHash: string;
    transactionsRoot: string;
    receiptsRoot: string;
    logsBloom: string;
    timestamp: number;
    sqdTxCount: number;
    sqdLogCount: number;
  };
  providers: ProviderVerdict[];
}

export function LiveFeed({ snapshots, chain }: { snapshots: Snapshot[]; chain: string }) {
  return (
    <div className="panel p-4">
      <div className="flex items-baseline justify-between mb-3">
        <h2 className="text-sm uppercase tracking-wider muted">Live feed</h2>
        <span className="muted text-xs">{snapshots.length} blocks</span>
      </div>
      <div className="space-y-3">
        {snapshots.length === 0 && (
          <div className="py-8 text-center muted text-sm">
            waiting for SQD Portal to emit the next block…
          </div>
        )}
        {snapshots
          .slice()
          .reverse()
          .slice(0, 25)
          .map((snap) => (
            <BlockCard key={snap.header.number} snap={snap} chain={chain} />
          ))}
      </div>
    </div>
  );
}

function BlockCard({ snap, chain }: { snap: Snapshot; chain: string }) {
  const bad = snap.providers.filter((p) => {
    if (p.fatal) return false;
    return Object.values(p.checks).some((c: any) => c.status === "fail");
  }).length;
  const rl = snap.providers.filter((p) => p.fatal?.kind === "rate-limited").length;
  return (
    <div className="panel-2 rounded-md p-3 border border-[var(--border)]">
      <div className="flex items-baseline gap-3 mb-2">
        <Link
          href={`/block/${chain}/${snap.header.number}`}
          className="font-semibold text-base hover:text-blue-400"
        >
          #{snap.header.number.toLocaleString()}
        </Link>
        <span className="hex muted truncate">{snap.header.hash}</span>
        <span className="muted text-xs ml-auto">
          {new Date(snap.header.timestamp * 1000).toLocaleTimeString()} · {snap.header.sqdTxCount} tx · {snap.header.sqdLogCount} logs
          {bad > 0 && (
            <>
              {" · "}
              <Pill tone="bad">{bad} fail</Pill>
            </>
          )}
          {rl > 0 && (
            <>
              {" · "}
              <Pill tone="warn">{rl} 429</Pill>
            </>
          )}
        </span>
      </div>
      <table className="w-full text-xs">
        <thead>
          <tr className="muted text-left uppercase tracking-wider">
            <th className="py-1">Provider</th>
            {CHECKS.map((c) => (
              <th key={c.key} className="py-1" title={c.tooltip}>
                {c.label}
              </th>
            ))}
            <th className="py-1 text-right">ms</th>
          </tr>
        </thead>
        <tbody>
          {snap.providers.map((p) => (
            <tr key={p.providerId} className="border-t border-[var(--border)]">
              <td className="py-1">{p.label}</td>
              {CHECKS.map((c) => {
                const r = p.fatal
                  ? p.fatal.kind === "rate-limited"
                    ? { status: "rate-limited" }
                    : { status: "error", error: p.fatal.error }
                  : p.checks[c.key] ?? { status: "na" };
                return (
                  <td key={c.key} className="py-1">
                    <CheckCell status={r.status as any} detail={r} />
                  </td>
                );
              })}
              <td className="py-1 text-right hex">{p.ms}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

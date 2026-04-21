"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { Pill } from "@/components/Pill";
import {
  BloomHeatmap,
  ExplainBanner,
  LogIndexTimeline,
  RootDiffStrip,
} from "@/components/ForensicView";

const CHECK_LABELS: Record<string, string> = {
  "tx-trie": "Transactions trie",
  "receipts-trie": "Receipts trie",
  "logs-bloom": "Logs bloom",
  "log-indices": "Log-index continuity",
  "parent-chain": "Parent-hash link",
  "sqd-tx-diff": "Tx set vs SQD",
  "sqd-log-diff": "Log set vs SQD",
};

export default function BlockForensic({
  params,
}: {
  params: { chain: string; number: string };
}) {
  const { chain, number } = params;
  const [data, setData] = useState<any | null>(null);
  const [err, setErr] = useState<string | null>(null);

  useEffect(() => {
    const load = async () => {
      try {
        const r = await fetch(`/api/block/${chain}/${number}`, { cache: "no-store" });
        if (!r.ok) {
          const e = await r.json().catch(() => ({}));
          setErr(e.error ?? `HTTP ${r.status}`);
          return;
        }
        setData((await r.json()).snapshot);
      } catch (e: any) {
        setErr(String(e?.message ?? e));
      }
    };
    load();
  }, [chain, number]);

  if (err) {
    return (
      <div className="p-8">
        <Link href="/" className="muted text-sm">
          ← back
        </Link>
        <div className="mt-4 panel p-6">
          <h1 className="font-semibold">Block not in rolling window</h1>
          <p className="muted text-sm mt-2">
            {err}. The window keeps the most recent ~200 blocks; older blocks are evicted.
          </p>
        </div>
      </div>
    );
  }

  if (!data) {
    return (
      <div className="p-8 muted">loading block #{number}…</div>
    );
  }

  const header = data.header;
  return (
    <div className="p-6 space-y-6 max-w-[1200px] mx-auto">
      <Link href="/" className="muted text-sm">← back to dashboard</Link>

      <div className="panel p-4">
        <div className="flex items-baseline gap-3">
          <h1 className="text-xl font-semibold">Block #{header.number.toLocaleString()}</h1>
          <span className="muted text-xs">{chain}</span>
        </div>
        <div className="hex text-xs muted mt-2">
          <div>hash: {header.hash}</div>
          <div>parent: {header.parentHash}</div>
          <div>tx root: {header.transactionsRoot}</div>
          <div>rcpt root: {header.receiptsRoot}</div>
          <div>bloom: {header.logsBloom.slice(0, 66)}…</div>
          <div>
            {header.sqdTxCount} transactions · {header.sqdLogCount} logs (per SQD)
          </div>
        </div>
      </div>

      {data.providers.map((pv: any) => (
        <ProviderSection key={pv.providerId} pv={pv} header={header} />
      ))}
    </div>
  );
}

function ProviderSection({ pv, header }: { pv: any; header: any }) {
  const fatal = pv.fatal;
  return (
    <div className="panel p-4 space-y-4">
      <div className="flex items-baseline gap-3">
        <h2 className="text-base font-semibold">{pv.label}</h2>
        <span className="muted text-xs">{pv.ms} ms</span>
        {fatal && <Pill tone={fatal.kind === "rate-limited" ? "warn" : "bad"}>{fatal.kind}</Pill>}
      </div>
      {fatal?.error && (
        <div className="muted text-xs hex">{fatal.error}</div>
      )}

      {!fatal && (
        <>
          {Object.entries(CHECK_LABELS).map(([key, label]) => {
            const r = pv.checks[key];
            if (!r) return null;
            return (
              <div key={key} className="space-y-2">
                <div className="flex items-center gap-2">
                  <span className="font-medium text-sm">{label}</span>
                  <Pill
                    tone={
                      r.status === "pass"
                        ? "ok"
                        : r.status === "fail"
                          ? "bad"
                          : r.status === "rate-limited"
                            ? "warn"
                            : "na"
                    }
                  >
                    {r.status}
                  </Pill>
                </div>
                {renderDetail(key, r, header)}
              </div>
            );
          })}
        </>
      )}
    </div>
  );
}

function renderDetail(key: string, r: any, header: any) {
  if (r.status === "pass") {
    return (
      <ExplainBanner
        text={explainPass(key, header)}
      />
    );
  }
  if (r.status !== "fail") {
    return (
      <div className="muted text-xs">
        {r.reason ?? r.error ?? r.status}
      </div>
    );
  }

  if (key === "tx-trie") {
    return (
      <>
        <ExplainBanner
          text={`We rebuilt the transactions Merkle Patricia Trie from this provider's raw transaction bytes (${r.detail.source ?? "raw-by-hash"}). The resulting root does not match the root committed in the block header.`}
        />
        <RootDiffStrip
          label="transactionsRoot"
          computed={r.detail.computed}
          expected={r.detail.expected}
        />
      </>
    );
  }
  if (key === "receipts-trie") {
    return (
      <>
        <ExplainBanner text="We rebuilt the receipts MPT from this provider's eth_getBlockReceipts output. The resulting root does not match the root committed in the block header — a field in one or more receipts differs from what the chain signed." />
        <RootDiffStrip
          label="receiptsRoot"
          computed={r.detail.computed}
          expected={r.detail.expected}
        />
      </>
    );
  }
  if (key === "logs-bloom") {
    return (
      <>
        <ExplainBanner
          text={`The 2048-bit logsBloom recomputed from this provider's logs differs from the header. Missing bits (${r.detail.missingTotal}) indicate the provider under-reported logs; extra bits (${r.detail.extraTotal}) indicate it added spurious logs.`}
        />
        <BloomHeatmap computed={r.detail.computed} expected={header.logsBloom} />
      </>
    );
  }
  if (key === "log-indices") {
    return (
      <>
        <ExplainBanner text="Log indices in a block must be 0..N with no gaps. This provider's log set has gaps or duplicates." />
        <LogIndexTimeline
          count={r.detail.count}
          max={r.detail.max}
          gaps={r.detail.gaps}
          duplicates={r.detail.duplicates}
        />
      </>
    );
  }
  if (key === "parent-chain") {
    return (
      <>
        <ExplainBanner text="This provider's parentHash for this block does not match the prior block's hash that SQD previously reported. A broken chain link is either a missed reorg or an inconsistent view." />
        <RootDiffStrip
          label="parentHash link"
          computed={r.detail.got}
          expected={r.detail.expected}
        />
      </>
    );
  }
  if (key === "sqd-tx-diff" || key === "sqd-log-diff") {
    return (
      <>
        <ExplainBanner
          text={
            key === "sqd-tx-diff"
              ? `This provider's set of transaction hashes differs from SQD's validated set. ${r.detail.missingTotal} missing, ${r.detail.extraTotal} extra.`
              : `This provider's set of (tx, logIndex) pairs differs from SQD's validated set. ${r.detail.missingTotal} missing, ${r.detail.extraTotal} extra.`
          }
        />
        <div className="panel-2 rounded p-3 border border-[var(--border)] hex text-[11px] space-y-2">
          {r.detail.missing.length > 0 && (
            <div>
              <div className="muted mb-1">In SQD, missing from this RPC:</div>
              <ul className="list-disc list-inside text-[var(--bad)]">
                {r.detail.missing.map((m: string) => (
                  <li key={m}>{m}</li>
                ))}
              </ul>
            </div>
          )}
          {r.detail.extra.length > 0 && (
            <div>
              <div className="muted mb-1">In this RPC, missing from SQD:</div>
              <ul className="list-disc list-inside text-[var(--warn)]">
                {r.detail.extra.map((m: string) => (
                  <li key={m}>{m}</li>
                ))}
              </ul>
            </div>
          )}
        </div>
      </>
    );
  }
  return (
    <div className="hex text-xs muted">{JSON.stringify(r.detail).slice(0, 400)}</div>
  );
}

function explainPass(key: string, header: any): string {
  switch (key) {
    case "tx-trie":
      return `Rebuilt the transactions MPT from this provider's raw transactions and matched header.transactionsRoot = ${header.transactionsRoot.slice(0, 18)}…`;
    case "receipts-trie":
      return `Rebuilt the receipts MPT from eth_getBlockReceipts and matched header.receiptsRoot = ${header.receiptsRoot.slice(0, 18)}…`;
    case "logs-bloom":
      return `Recomputed the 2048-bit logsBloom from this provider's logs; byte-for-byte match against the header.`;
    case "log-indices":
      return `Log indices are 0..${header.sqdLogCount - 1}; no gaps, no duplicates.`;
    case "parent-chain":
      return `parentHash links correctly to the prior block reported by SQD.`;
    case "sqd-tx-diff":
      return `Provider's transaction-hash set equals SQD's validated set.`;
    case "sqd-log-diff":
      return `Provider's (txHash, logIndex) set equals SQD's validated set.`;
    default:
      return "Check passed.";
  }
}

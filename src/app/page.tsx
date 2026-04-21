"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { ChainPicker } from "@/components/ChainPicker";
import { Pill } from "@/components/Pill";
import { CheckCell } from "@/components/CheckCell";
import {
  BloomHeatmap,
  ExplainBanner,
  LogIndexTimeline,
  RootDiffStrip,
} from "@/components/ForensicView";

const CHECKS: { key: string; label: string; tooltip: string }[] = [
  { key: "tx-trie", label: "Tx trie", tooltip: "Transactions MPT root rebuilt from raw signed transactions, compared to header.transactionsRoot." },
  { key: "receipts-trie", label: "Rcpt trie", tooltip: "Receipts MPT root rebuilt from eth_getBlockReceipts, compared to header.receiptsRoot." },
  { key: "logs-bloom", label: "Bloom", tooltip: "2048-bit bloom recomputed from logs (address + indexed topics), byte-compared to header.logsBloom." },
  { key: "log-indices", label: "LogIdx", tooltip: "Log indices 0..N must be continuous with no gaps." },
  { key: "parent-chain", label: "ParentH", tooltip: "The RPC's parentHash must equal the parentHash SQD reported for the same block." },
  { key: "sqd-tx-diff", label: "Tx=SQD", tooltip: "RPC's tx-hash set equals SQD's validated set." },
  { key: "sqd-log-diff", label: "Log=SQD", tooltip: "RPC's (txHash, logIndex) set equals SQD's validated set." },
];

interface ChainsMeta {
  chains: { id: string; label: string; providerCount: number }[];
}

interface ProviderReport {
  providerId: string;
  label: string;
  url?: string;
  kind: "rpc" | "sqd";
  ms: number;
  ok: boolean;
  rateLimited?: boolean;
  error?: string;
  txCount?: number;
  logCount?: number;
  checks: Record<string, any>;
}

interface Report {
  chain: string;
  blockNumber: number;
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
  providers: ProviderReport[];
  totalMs: number;
}

export default function Home() {
  const [chainId, setChainId] = useState<string>("ethereum");
  const [chains, setChains] = useState<ChainsMeta["chains"]>([]);
  const [input, setInput] = useState<string>("");
  const [loading, setLoading] = useState<boolean>(false);
  const [error, setError] = useState<string | null>(null);
  const [report, setReport] = useState<Report | null>(null);
  const [expanded, setExpanded] = useState<{ providerId: string; check: string } | null>(null);

  useEffect(() => {
    fetch("/api/providers")
      .then((r) => r.json())
      .then((j) => setChains(j.chains ?? []))
      .catch(() => {
        /* ignore */
      });
  }, []);

  const submit = useCallback(
    async (q: { block?: string; tx?: string; latest?: boolean }) => {
      setLoading(true);
      setError(null);
      setReport(null);
      setExpanded(null);
      const params = new URLSearchParams({ chain: chainId });
      if (q.latest) params.set("latest", "1");
      else if (q.tx) params.set("tx", q.tx);
      else if (q.block) params.set("block", q.block);
      try {
        const r = await fetch(`/api/validate?${params.toString()}`);
        const j = await r.json();
        if (!j.ok) {
          setError(j.error ?? `HTTP ${r.status}`);
          return;
        }
        setReport(j.report as Report);
      } catch (e: any) {
        setError(String(e?.message ?? e));
      } finally {
        setLoading(false);
      }
    },
    [chainId],
  );

  const onSubmit = useCallback(
    (e: React.FormEvent) => {
      e.preventDefault();
      const v = input.trim();
      if (!v) return;
      if (/^0x[0-9a-fA-F]{64}$/.test(v)) submit({ tx: v });
      else submit({ block: v });
    },
    [input, submit],
  );

  return (
    <div className="min-h-screen">
      <header className="border-b border-[var(--border)] px-6 py-4 flex items-center gap-6">
        <div>
          <h1 className="text-lg font-semibold">RPC Scorecard</h1>
          <p className="muted text-xs max-w-xl">
            Enter a block number or tx hash. We re-derive the block's cryptographic commitments
            (<span className="font-mono">transactionsRoot</span>, <span className="font-mono">receiptsRoot</span>,{" "}
            <span className="font-mono">logsBloom</span>) from every public RPC and from the SQD Portal, and
            check them against the header consensus signed.
          </p>
        </div>
        <div className="ml-auto">
          <ChainPicker chains={chains} current={chainId} onChange={setChainId} />
        </div>
      </header>

      <main className="px-6 py-6 max-w-[1200px] mx-auto space-y-6">
        <form onSubmit={onSubmit} className="panel p-4 flex flex-wrap items-center gap-3">
          <input
            type="text"
            value={input}
            onChange={(e) => setInput(e.target.value)}
            placeholder="Block number (e.g. 20000000) or tx hash (0x…)"
            className="flex-1 min-w-[280px] panel-2 px-3 py-2 text-sm rounded hex focus:outline-none focus:ring-1 focus:ring-blue-400 border border-[var(--border)]"
          />
          <button
            type="submit"
            disabled={loading}
            className="px-4 py-2 text-sm rounded bg-blue-500/20 border border-blue-400/40 hover:bg-blue-500/30 disabled:opacity-50"
          >
            {loading ? "validating…" : "Validate"}
          </button>
          <button
            type="button"
            disabled={loading}
            onClick={() => submit({ latest: true })}
            className="px-4 py-2 text-sm rounded panel-2 border border-[var(--border)] hover:bg-white/5 disabled:opacity-50"
          >
            Latest finalized
          </button>
        </form>

        {error && (
          <div className="panel p-4 border-l-4 border-[var(--bad)]">
            <div className="text-sm font-semibold text-[var(--bad)] mb-1">Could not validate</div>
            <div className="hex text-xs muted break-all">{error}</div>
          </div>
        )}

        {loading && (
          <div className="panel p-6 text-center muted">
            Fanning out to SQD Portal + {chains.find((c) => c.id === chainId)?.providerCount ?? "?"} RPC providers…
          </div>
        )}

        {report && (
          <>
            <HeaderCard report={report} />
            <ResultsTable
              report={report}
              onCellClick={(providerId, check) =>
                setExpanded((x) => (x?.providerId === providerId && x?.check === check ? null : { providerId, check }))
              }
            />
            {expanded && <Forensic report={report} expanded={expanded} />}
            <BlogCallout chain={chainId} blockNumber={report.blockNumber} />
          </>
        )}

        {!report && !loading && !error && <Intro />}
      </main>
    </div>
  );
}

function Intro() {
  return (
    <div className="panel p-6 space-y-4">
      <h2 className="text-base font-semibold">What this does</h2>
      <p className="muted text-sm leading-relaxed">
        Every EVM block header commits to the block's transactions, receipts, and logs via Merkle Patricia
        Trie roots and a 2048-bit bloom filter. Any RPC that returns different bytes for the same block can be
        caught by recomputing those commitments. SQD does this at ingestion; most pipelines do not. This page
        does it on-demand for any block you specify.
      </p>
      <ul className="list-disc list-inside muted text-sm space-y-1">
        <li>One green column: SQD Portal — its validated view re-derives the commitments that match the header.</li>
        <li>One column per public RPC: same check, re-derived from whatever bytes the RPC returned.</li>
        <li>Red = RPC's own payload doesn't reproduce the root it handed out. Click a cell for byte-level diff.</li>
      </ul>
      <p className="muted text-xs">Try block 20000000 on Ethereum, or paste any tx hash to look up its block.</p>
    </div>
  );
}

function HeaderCard({ report }: { report: Report }) {
  const h = report.header;
  const passes = report.providers.filter((p) =>
    Object.values(p.checks).every((c: any) => c.status === "pass" || c.status === "na"),
  ).length;
  const fails = report.providers.filter((p) =>
    Object.values(p.checks).some((c: any) => c.status === "fail"),
  ).length;
  const errors = report.providers.filter((p) => p.error).length;

  return (
    <div className="panel p-4">
      <div className="flex items-baseline gap-4 flex-wrap">
        <div>
          <div className="muted text-xs uppercase tracking-wider">Block</div>
          <div className="text-2xl font-semibold hex">#{h.number.toLocaleString()}</div>
        </div>
        <div className="hex text-[11px] muted">
          <div>hash: {h.hash}</div>
          <div>parent: {h.parentHash}</div>
          <div>tx root: {h.transactionsRoot}</div>
          <div>rcpt root: {h.receiptsRoot}</div>
          <div>{h.sqdTxCount} transactions · {h.sqdLogCount} logs · {new Date(h.timestamp * 1000).toISOString()}</div>
        </div>
        <div className="ml-auto flex gap-2">
          <Pill tone="ok">{passes} clean</Pill>
          {fails > 0 && <Pill tone="bad">{fails} caught</Pill>}
          {errors > 0 && <Pill tone="warn">{errors} errored</Pill>}
          <span className="muted text-xs self-center">{report.totalMs} ms</span>
        </div>
      </div>
    </div>
  );
}

function ResultsTable({
  report,
  onCellClick,
}: {
  report: Report;
  onCellClick: (providerId: string, check: string) => void;
}) {
  return (
    <div className="panel p-4">
      <div className="flex items-baseline justify-between mb-3">
        <h2 className="text-sm uppercase tracking-wider muted">Per-provider verdict</h2>
        <span className="muted text-xs">click any cell for the underlying bytes</span>
      </div>
      <table className="w-full text-sm">
        <thead>
          <tr className="muted text-left text-xs uppercase tracking-wider border-b border-[var(--border)]">
            <th className="py-2 pr-4">Source</th>
            {CHECKS.map((c) => (
              <th key={c.key} className="py-2 px-2" title={c.tooltip}>
                {c.label}
              </th>
            ))}
            <th className="py-2 text-right pl-2">ms</th>
            <th className="py-2 text-right pl-2">tx / log</th>
          </tr>
        </thead>
        <tbody>
          {report.providers.map((pv) => (
            <tr key={pv.providerId} className="border-b border-[var(--border)]">
              <td className="py-2 pr-4">
                <div className="flex items-center gap-2">
                  <span className={`font-medium ${pv.kind === "sqd" ? "text-[var(--accent)]" : ""}`}>{pv.label}</span>
                  {pv.kind === "sqd" && <Pill tone="neutral">reference</Pill>}
                </div>
                {pv.url && <div className="muted text-[11px] hex">{pv.url}</div>}
              </td>
              {CHECKS.map((c) => {
                const r = pv.error
                  ? pv.rateLimited
                    ? { status: "rate-limited" }
                    : { status: "error", error: pv.error }
                  : pv.checks[c.key] ?? { status: "na" };
                return (
                  <td key={c.key} className="py-2 px-2">
                    <CheckCell
                      status={r.status as any}
                      detail={r}
                      onClick={() => onCellClick(pv.providerId, c.key)}
                    />
                  </td>
                );
              })}
              <td className="py-2 text-right hex pl-2">{pv.ms}</td>
              <td className="py-2 text-right hex pl-2">
                {pv.txCount ?? "–"} / {pv.logCount ?? "–"}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function Forensic({
  report,
  expanded,
}: {
  report: Report;
  expanded: { providerId: string; check: string };
}) {
  const pv = report.providers.find((p) => p.providerId === expanded.providerId);
  if (!pv) return null;
  const r = pv.checks[expanded.check];
  if (!r) return null;
  const label = CHECKS.find((c) => c.key === expanded.check)?.label ?? expanded.check;

  return (
    <div className="panel p-4 space-y-3">
      <div className="flex items-center gap-3">
        <h3 className="text-sm font-semibold">
          {pv.label} · {label}
        </h3>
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
      <ForensicDetail check={expanded.check} result={r} header={report.header} />
    </div>
  );
}

function ForensicDetail({
  check,
  result,
  header,
}: {
  check: string;
  result: any;
  header: Report["header"];
}) {
  if (result.status === "pass") {
    return <ExplainBanner text={passExplain(check, header)} />;
  }
  if (result.status !== "fail") {
    return (
      <div className="hex text-xs muted">{result.reason ?? result.error ?? result.status}</div>
    );
  }

  if (check === "tx-trie") {
    return (
      <>
        <ExplainBanner
          text={`We rebuilt the transactions trie from this source's raw signed transactions (${result.detail.source ?? "raw-by-hash"}). The resulting root does not match the root committed in the block header.`}
        />
        <RootDiffStrip label="transactionsRoot" computed={result.detail.computed} expected={result.detail.expected} />
      </>
    );
  }
  if (check === "receipts-trie") {
    return (
      <>
        <ExplainBanner text="We rebuilt the receipts trie from this source's eth_getBlockReceipts output. The resulting root does not match the root committed in the block header — a field in one or more receipts differs from what the chain signed." />
        <RootDiffStrip label="receiptsRoot" computed={result.detail.computed} expected={result.detail.expected} />
      </>
    );
  }
  if (check === "logs-bloom") {
    return (
      <>
        <ExplainBanner
          text={`The 2048-bit logsBloom recomputed from this source's logs differs from the header. Missing bits (${result.detail.missingTotal}) → logs under-reported; extra bits (${result.detail.extraTotal}) → logs over-reported.`}
        />
        <BloomHeatmap computed={result.detail.computed} expected={header.logsBloom} />
      </>
    );
  }
  if (check === "log-indices") {
    return (
      <>
        <ExplainBanner text="Log indices in a block must be 0..N with no gaps. This source's log set has gaps or duplicates." />
        <LogIndexTimeline
          count={result.detail.count}
          max={result.detail.max}
          gaps={result.detail.gaps}
          duplicates={result.detail.duplicates}
        />
      </>
    );
  }
  if (check === "parent-chain") {
    return (
      <>
        <ExplainBanner text="This RPC's parentHash disagrees with SQD's parentHash for the same block — they are looking at different chains or a reorged fork." />
        <RootDiffStrip label="parentHash" computed={result.detail.got} expected={result.detail.expected} />
      </>
    );
  }
  if (check === "sqd-tx-diff" || check === "sqd-log-diff") {
    return (
      <>
        <ExplainBanner
          text={
            check === "sqd-tx-diff"
              ? `This RPC's set of transaction hashes differs from SQD's validated set. ${result.detail.missingTotal} missing, ${result.detail.extraTotal} extra.`
              : `This RPC's set of (tx, logIndex) pairs differs from SQD's validated set. ${result.detail.missingTotal} missing, ${result.detail.extraTotal} extra.`
          }
        />
        <div className="panel-2 rounded p-3 border border-[var(--border)] hex text-[11px] space-y-2">
          {result.detail.missing.length > 0 && (
            <div>
              <div className="muted mb-1">In SQD, missing from this RPC:</div>
              <ul className="list-disc list-inside text-[var(--bad)]">
                {result.detail.missing.map((m: string) => (
                  <li key={m}>{m}</li>
                ))}
              </ul>
            </div>
          )}
          {result.detail.extra.length > 0 && (
            <div>
              <div className="muted mb-1">In this RPC, missing from SQD:</div>
              <ul className="list-disc list-inside text-[var(--warn)]">
                {result.detail.extra.map((m: string) => (
                  <li key={m}>{m}</li>
                ))}
              </ul>
            </div>
          )}
        </div>
      </>
    );
  }
  return <div className="hex text-xs muted">{JSON.stringify(result.detail).slice(0, 400)}</div>;
}

function passExplain(check: string, header: Report["header"]): string {
  switch (check) {
    case "tx-trie":
      return `Rebuilt the transactions MPT from this source's raw transactions → matched header.transactionsRoot = ${header.transactionsRoot.slice(0, 18)}…`;
    case "receipts-trie":
      return `Rebuilt the receipts MPT from eth_getBlockReceipts → matched header.receiptsRoot = ${header.receiptsRoot.slice(0, 18)}…`;
    case "logs-bloom":
      return `Recomputed the 2048-bit logsBloom from this source's logs → byte-for-byte match with the header.`;
    case "log-indices":
      return `Log indices are 0..${header.sqdLogCount - 1} with no gaps or duplicates.`;
    case "parent-chain":
      return `This RPC's parentHash agrees with SQD's parentHash for this block.`;
    case "sqd-tx-diff":
      return `This RPC's transaction-hash set equals SQD's validated set.`;
    case "sqd-log-diff":
      return `This RPC's (txHash, logIndex) set equals SQD's validated set.`;
    default:
      return "Check passed.";
  }
}

function BlogCallout({ chain, blockNumber }: { chain: string; blockNumber: number }) {
  return (
    <div className="panel p-4 text-xs leading-relaxed muted">
      <p>
        The <span className="font-mono">transactionsRoot</span>,{" "}
        <span className="font-mono">receiptsRoot</span>, <span className="font-mono">logsBloom</span>, and{" "}
        <span className="font-mono">parentHash</span> fields in every block header commit transitively to the
        block's entire tx/receipt/log content. An RPC can't fake them without detection as long as the consumer
        recomputes on arrival. This page does exactly that.
      </p>
      <p className="mt-2">
        Want the JSON report?{" "}
        <Link
          href={`/api/validate?chain=${chain}&block=${blockNumber}`}
          className="text-[var(--accent)] underline"
        >
          /api/validate?chain={chain}&block={blockNumber}
        </Link>
      </p>
    </div>
  );
}

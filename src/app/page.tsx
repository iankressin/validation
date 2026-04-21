"use client";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ChainPicker } from "@/components/ChainPicker";
import { Leaderboard } from "@/components/Leaderboard";
import { LiveFeed } from "@/components/LiveFeed";

interface Providers {
  chains: { id: string; label: string; providerCount: number }[];
  chain: {
    id: string;
    label: string;
    providers: { id: string; label: string; url: string; supportsGetBlockReceipts: boolean }[];
  };
  leaderboard: any[];
  latestBlock?: number;
  windowSize: number;
  windowCapacity: number;
  stream?: { running: boolean; lastBlock?: number; lastError?: string; sample: number };
}

export default function Dashboard() {
  const [chainId, setChainId] = useState<string>("ethereum");
  const [meta, setMeta] = useState<Providers | null>(null);
  const [snapshots, setSnapshots] = useState<any[]>([]);
  const sseRef = useRef<EventSource | null>(null);

  const refreshMeta = useCallback(async (id: string) => {
    const r = await fetch(`/api/providers?chain=${id}`, { cache: "no-store" });
    if (r.ok) setMeta(await r.json());
  }, []);

  useEffect(() => {
    refreshMeta(chainId);
    const t = setInterval(() => refreshMeta(chainId), 5_000);
    return () => clearInterval(t);
  }, [chainId, refreshMeta]);

  useEffect(() => {
    sseRef.current?.close();
    setSnapshots([]);
    const es = new EventSource(`/api/stream?chain=${chainId}`);
    sseRef.current = es;
    es.onmessage = (ev) => {
      try {
        const data = JSON.parse(ev.data);
        if (data.kind === "verdict") {
          const snap = data.payload;
          if (snap?.chain !== chainId) return;
          setSnapshots((prev) => {
            const next = prev.filter((s) => s.header.number !== snap.header.number);
            next.push(snap);
            next.sort((a, b) => a.header.number - b.header.number);
            return next.slice(-200);
          });
        }
      } catch {
        /* ignore */
      }
    };
    es.onerror = () => {
      /* browser will reconnect automatically */
    };
    return () => {
      es.close();
    };
  }, [chainId]);

  const switchChain = useCallback(async (id: string) => {
    setChainId(id);
    await fetch("/api/chain", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ chain: id }),
    });
    refreshMeta(id);
  }, [refreshMeta]);

  const header = meta?.chain;
  const providers = header?.providers ?? [];

  const lastSnap = snapshots[snapshots.length - 1];
  const streamStatus = meta?.stream;

  return (
    <div className="min-h-screen">
      <header className="border-b border-[var(--border)] px-6 py-4 flex items-center gap-6">
        <div>
          <h1 className="text-lg font-semibold">RPC Scorecard</h1>
          <p className="muted text-xs">
            Live verification of public EVM RPC providers against block‑header commitments. Ground truth: SQD Portal.
          </p>
        </div>
        <div className="ml-auto flex items-center gap-6">
          <ChainPicker
            chains={meta?.chains ?? []}
            current={chainId}
            onChange={switchChain}
          />
          <div className="text-xs muted">
            {streamStatus?.running ? (
              <>
                stream&nbsp;live · last #{streamStatus.lastBlock ?? "–"} · sample=1/{streamStatus.sample}
              </>
            ) : (
              <>stream idle</>
            )}
          </div>
        </div>
      </header>

      <main className="px-6 py-6 grid grid-cols-1 lg:grid-cols-[380px,1fr] gap-6">
        <aside className="space-y-4">
          <Leaderboard
            rows={meta?.leaderboard ?? []}
            providers={providers as any}
            windowSize={meta?.windowSize ?? 0}
          />
          <BlogCallout />
        </aside>

        <section>
          <HeaderSummary
            latest={lastSnap?.header}
            windowSize={meta?.windowSize ?? 0}
            windowCapacity={meta?.windowCapacity ?? 0}
          />
          <div className="mt-4">
            <LiveFeed snapshots={snapshots} chain={chainId} />
          </div>
        </section>
      </main>
    </div>
  );
}

function HeaderSummary({
  latest,
  windowSize,
  windowCapacity,
}: {
  latest?: any;
  windowSize: number;
  windowCapacity: number;
}) {
  return (
    <div className="panel p-4">
      <div className="flex items-baseline gap-4">
        <div>
          <div className="muted text-xs uppercase tracking-wider">Latest block</div>
          <div className="text-2xl font-semibold hex">
            {latest ? `#${latest.number.toLocaleString()}` : "—"}
          </div>
        </div>
        {latest && (
          <div className="ml-4 hex text-[11px] muted">
            <div>tx&nbsp;root: {short(latest.transactionsRoot)}</div>
            <div>rcpt root: {short(latest.receiptsRoot)}</div>
          </div>
        )}
        <div className="ml-auto muted text-xs">
          window: {windowSize} / {windowCapacity}
        </div>
      </div>
    </div>
  );
}

function short(s?: string): string {
  if (!s) return "";
  return s.length > 20 ? `${s.slice(0, 10)}…${s.slice(-8)}` : s;
}

function BlogCallout() {
  return (
    <div className="panel p-4 text-xs leading-relaxed">
      <h3 className="text-sm font-semibold mb-2">Why this page exists</h3>
      <p className="muted">
        Every EVM block header ships with cryptographic commitments to the block's transactions, receipts, and
        event logs — <span className="font-mono">transactionsRoot</span>,{" "}
        <span className="font-mono">receiptsRoot</span>, <span className="font-mono">logsBloom</span>, and{" "}
        <span className="font-mono">parentHash</span>. Any RPC that hands you back different bytes for the
        same block can be caught by re-deriving those commitments locally. SQD does this at ingestion; most
        pipelines don't. This page does it live, in your browser, against a fleet of public RPCs.
      </p>
      <ul className="mt-2 list-disc list-inside muted space-y-0.5">
        <li>Green ✓ — check passed</li>
        <li>Red ✗ — check failed (click cell for detail)</li>
        <li>– — not applicable (e.g. provider lacks eth_getBlockReceipts)</li>
        <li>429 — provider rate-limited us; not a strike</li>
      </ul>
    </div>
  );
}

import { NextRequest } from "next/server";
import { CHAINS, getChain, DEFAULT_CHAIN_ID } from "@/lib/chains";
import { window_ } from "@/lib/state/rolling-window";
import { status } from "@/lib/sqd/portal-stream";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function serialize(obj: unknown): string {
  return JSON.stringify(obj, (_k, v) => (typeof v === "bigint" ? v.toString() : v));
}

export async function GET(req: NextRequest) {
  const chainId = req.nextUrl.searchParams.get("chain") ?? DEFAULT_CHAIN_ID;
  const chain = getChain(chainId);
  const leaderboard = window_.getLeaderboard(chainId);
  const snapshots = window_.getSnapshots(chainId);
  const latest = snapshots[snapshots.length - 1];
  const body = {
    chains: CHAINS.map((c) => ({ id: c.id, label: c.label, providerCount: c.providers.length })),
    chain: {
      id: chain.id,
      label: chain.label,
      providers: chain.providers.map((p) => ({ id: p.id, label: p.label, url: p.url, supportsGetBlockReceipts: p.supportsGetBlockReceipts })),
    },
    leaderboard,
    latestBlock: latest?.header.number,
    windowSize: snapshots.length,
    windowCapacity: window_.capacity,
    stream: status(chainId),
  };
  return new Response(serialize(body), {
    headers: { "content-type": "application/json" },
  });
}

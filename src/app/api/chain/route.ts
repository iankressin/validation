import { NextRequest } from "next/server";
import { CHAINS, getChain } from "@/lib/chains";
import { startChain, stopChain, status } from "@/lib/sqd/portal-stream";
import { bus } from "@/lib/state/broadcast";
import { window_ } from "@/lib/state/rolling-window";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(req: NextRequest) {
  const body = (await req.json().catch(() => ({}))) as { chain?: string; sample?: number };
  const chainId = body.chain;
  if (!chainId) {
    return new Response(JSON.stringify({ error: "chain required" }), {
      status: 400,
      headers: { "content-type": "application/json" },
    });
  }
  const chain = getChain(chainId);
  // Stop all other chains to keep a single active stream
  for (const c of CHAINS) {
    if (c.id !== chain.id) {
      stopChain(c.id);
      window_.clear(c.id);
    }
  }
  const started = await startChain(chain.id, body.sample ?? 3);
  bus.publish({ kind: "chain-switch", payload: { chain: chain.id } });
  return new Response(JSON.stringify({ ok: true, status: started ?? status(chain.id) }), {
    headers: { "content-type": "application/json" },
  });
}

import { NextRequest } from "next/server";
import { CHAINS, getChain, DEFAULT_CHAIN_ID } from "@/lib/chains";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  const chainId = req.nextUrl.searchParams.get("chain") ?? DEFAULT_CHAIN_ID;
  const chain = getChain(chainId);
  const body = {
    chains: CHAINS.map((c) => ({ id: c.id, label: c.label, providerCount: c.providers.length })),
    chain: {
      id: chain.id,
      label: chain.label,
      providers: chain.providers.map((p) => ({
        id: p.id,
        label: p.label,
        url: p.url,
        supportsGetBlockReceipts: p.supportsGetBlockReceipts,
      })),
    },
  };
  return new Response(JSON.stringify(body), {
    headers: { "content-type": "application/json" },
  });
}

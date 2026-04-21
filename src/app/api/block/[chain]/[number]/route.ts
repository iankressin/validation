import { NextRequest } from "next/server";
import { window_ } from "@/lib/state/rolling-window";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function serialize(obj: unknown): string {
  return JSON.stringify(obj, (_k, v) => (typeof v === "bigint" ? v.toString() : v));
}

export async function GET(
  _req: NextRequest,
  ctx: { params: { chain: string; number: string } },
) {
  const chain = ctx.params.chain;
  const n = parseInt(ctx.params.number, 10);
  if (!Number.isFinite(n)) {
    return new Response(JSON.stringify({ error: "invalid block number" }), {
      status: 400,
      headers: { "content-type": "application/json" },
    });
  }
  const snap = window_.getSnapshot(chain, n);
  if (!snap) {
    return new Response(JSON.stringify({ error: "not in window" }), {
      status: 404,
      headers: { "content-type": "application/json" },
    });
  }
  return new Response(serialize({ snapshot: snap }), {
    headers: { "content-type": "application/json" },
  });
}

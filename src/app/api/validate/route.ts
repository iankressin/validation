import { NextRequest } from "next/server";
import {
  validateOneBlock,
  finalizeReports,
  resolveTxToBlock,
} from "@/lib/validate/validate-one-block";
import { DEFAULT_CHAIN_ID, getChain, type HexString } from "@/lib/chains";
import { latestFinalizedBlock } from "@/lib/sqd/portal-one-shot";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

function stringify(obj: unknown): string {
  return JSON.stringify(obj, (_k, v) => (typeof v === "bigint" ? v.toString() : v));
}

export async function GET(req: NextRequest) {
  const p = req.nextUrl.searchParams;
  const chainId = p.get("chain") ?? DEFAULT_CHAIN_ID;
  const txHash = p.get("tx");
  const blockStr = p.get("block");
  const wantLatest = p.get("latest") === "1";

  try {
    // Sanity-check the chain exists.
    getChain(chainId);

    let blockNumber: number | null = null;

    if (wantLatest) {
      blockNumber = await latestFinalizedBlock(chainId);
    } else if (txHash) {
      if (!/^0x[0-9a-fA-F]{64}$/.test(txHash)) {
        return jsonError(`invalid tx hash: ${txHash}`, 400);
      }
      blockNumber = await resolveTxToBlock(chainId, txHash as HexString);
      if (blockNumber == null) {
        return jsonError(
          `Could not resolve tx ${txHash} to a block on ${chainId}. All RPCs returned null or unreachable.`,
          404,
        );
      }
    } else if (blockStr) {
      const n = blockStr.startsWith("0x")
        ? parseInt(blockStr, 16)
        : parseInt(blockStr, 10);
      if (!Number.isFinite(n) || n < 0) {
        return jsonError(`invalid block number: ${blockStr}`, 400);
      }
      blockNumber = n;
    } else {
      return jsonError("provide ?block=N or ?tx=0x… or ?latest=1", 400);
    }

    const report = await validateOneBlock(chainId, blockNumber!);
    await finalizeReports(report);

    return new Response(stringify({ ok: true, report }), {
      headers: { "content-type": "application/json" },
    });
  } catch (e: any) {
    return jsonError(e?.message ?? String(e), 500);
  }
}

function jsonError(message: string, status: number): Response {
  return new Response(stringify({ ok: false, error: message }), {
    status,
    headers: { "content-type": "application/json" },
  });
}

import pLimit from "p-limit";
import type { ProviderConfig, HexString } from "../chains";

type JsonRpcEnvelope<T> = { jsonrpc: "2.0"; id: number; result?: T; error?: { code: number; message: string } };

export interface RpcBlock {
  number: HexString;
  hash: HexString;
  parentHash: HexString;
  transactionsRoot: HexString;
  receiptsRoot: HexString;
  logsBloom: HexString;
  transactions: any[]; // full objects with hash
}

export interface RpcReceipt {
  type?: HexString;
  status?: HexString;
  cumulativeGasUsed: HexString;
  logsBloom: HexString;
  transactionHash: HexString;
  transactionIndex: HexString;
  logs: Array<{
    address: HexString;
    topics: HexString[];
    data: HexString;
    logIndex: HexString;
    transactionHash: HexString;
  }>;
}

export interface ProviderFetchResult {
  providerId: string;
  label: string;
  ms: number;
  ok: boolean;
  rateLimited?: boolean;
  error?: string;
  block?: RpcBlock;
  rawSignedTxs?: (string | null)[]; // null means provider refused eth_getRawTransactionByHash
  rawTxSource?: "raw-by-hash" | "reserialized";
  receipts?: RpcReceipt[] | null; // null if provider doesn't support eth_getBlockReceipts
}

const limiters = new Map<string, ReturnType<typeof pLimit>>();

function getLimiter(p: ProviderConfig): ReturnType<typeof pLimit> {
  const existing = limiters.get(p.id);
  if (existing) return existing;
  const l = pLimit(Math.max(1, Math.min(p.rpsCap, 8)));
  limiters.set(p.id, l);
  return l;
}

async function rpcCall<T>(url: string, method: string, params: any[], timeoutMs = 10_000): Promise<T> {
  const controller = new AbortController();
  const to = setTimeout(() => controller.abort(), timeoutMs);
  let response: Response;
  try {
    response = await fetch(url, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }),
      signal: controller.signal,
    });
  } finally {
    clearTimeout(to);
  }
  if (response.status === 429) {
    const err: any = new Error("rate-limited (429)");
    err.rateLimited = true;
    throw err;
  }
  if (!response.ok) {
    const body = await response.text().catch(() => "");
    throw new Error(`HTTP ${response.status}: ${body.slice(0, 200)}`);
  }
  const json = (await response.json()) as JsonRpcEnvelope<T>;
  if (json.error) {
    const err: any = new Error(json.error.message);
    err.code = json.error.code;
    throw err;
  }
  return json.result as T;
}

function toBlockTag(blockNumber: number): HexString {
  return `0x${blockNumber.toString(16)}` as HexString;
}

export async function fetchBlockFromProvider(
  provider: ProviderConfig,
  blockNumber: number,
): Promise<ProviderFetchResult> {
  const limit = getLimiter(provider);
  const start = Date.now();
  const tag = toBlockTag(blockNumber);
  try {
    return await limit(async () => {
      const block = await rpcCall<RpcBlock | null>(provider.url, "eth_getBlockByNumber", [tag, true]);
      if (!block) {
        return {
          providerId: provider.id,
          label: provider.label,
          ms: Date.now() - start,
          ok: false,
          error: "block not found",
        };
      }

      // Try raw txs first, fall back to reserialization if unsupported.
      let rawSignedTxs: (string | null)[] = [];
      let rawTxSource: "raw-by-hash" | "reserialized" = "raw-by-hash";
      try {
        const results = await Promise.all(
          block.transactions.map((tx: any) =>
            rpcCall<string | null>(provider.url, "eth_getRawTransactionByHash", [tx.hash]).catch(() => null),
          ),
        );
        if (results.some((r) => !r)) throw new Error("partial raw-tx support");
        rawSignedTxs = results;
      } catch {
        // Fall back to re-serializing via @ethereumjs/tx.
        const { serializeRpcTx } = await import("./raw-tx");
        rawSignedTxs = block.transactions.map((tx: any) => {
          try {
            return serializeRpcTx(tx);
          } catch {
            return null;
          }
        });
        rawTxSource = "reserialized";
      }

      // Receipts
      let receipts: RpcReceipt[] | null = null;
      if (provider.supportsGetBlockReceipts) {
        try {
          receipts = await rpcCall<RpcReceipt[]>(provider.url, "eth_getBlockReceipts", [tag]);
        } catch (e: any) {
          // Provider claimed support but errored — mark N/A for receipts check.
          receipts = null;
        }
      }

      return {
        providerId: provider.id,
        label: provider.label,
        ms: Date.now() - start,
        ok: true,
        block,
        rawSignedTxs,
        rawTxSource,
        receipts,
      };
    });
  } catch (e: any) {
    return {
      providerId: provider.id,
      label: provider.label,
      ms: Date.now() - start,
      ok: false,
      rateLimited: !!e?.rateLimited,
      error: e?.message ?? String(e),
    };
  }
}

import { getChain, type HexString } from "../chains";
import { fetchBlockFromProvider } from "../rpc/fetch-block";
import { fetchOneBlockFromPortal, type SqdBlock } from "../sqd/portal-one-shot";
import { serializeRpcTx } from "../rpc/raw-tx";
import { verifyTransactionsRoot } from "./trie-tx";
import { verifyReceiptsRoot, type RpcReceipt } from "./trie-receipts";
import { verifyLogsBloom, type BloomInput } from "./bloom";
import { verifyLogIndices } from "./log-indices";
import { crossCheckTxs, crossCheckLogs } from "./crosscheck-sqd";

export type CheckKind =
  | "tx-trie"
  | "receipts-trie"
  | "logs-bloom"
  | "log-indices"
  | "parent-chain"
  | "sqd-tx-diff"
  | "sqd-log-diff";

export type CheckResult =
  | { status: "pass" }
  | { status: "fail"; detail: any }
  | { status: "na"; reason: string }
  | { status: "error"; error: string };

export interface ProviderReport {
  providerId: string;
  label: string;
  url?: string;
  kind: "rpc" | "sqd";
  ms: number;
  ok: boolean;
  rateLimited?: boolean;
  error?: string;
  checks: Record<CheckKind, CheckResult>;
  /** number of txs/logs the provider reported (for context) */
  txCount?: number;
  logCount?: number;
}

export interface ValidationReport {
  chain: string;
  blockNumber: number;
  header: {
    number: number;
    hash: HexString;
    parentHash: HexString;
    transactionsRoot: HexString;
    receiptsRoot: HexString;
    logsBloom: HexString;
    timestamp: number;
    sqdTxCount: number;
    sqdLogCount: number;
  };
  /** the SQD column + every RPC, in one array; SQD is kind="sqd" */
  providers: ProviderReport[];
  /** total ms spent end-to-end */
  totalMs: number;
}

function emptyChecks(): Record<CheckKind, CheckResult> {
  return {
    "tx-trie": { status: "na", reason: "not run" },
    "receipts-trie": { status: "na", reason: "not run" },
    "logs-bloom": { status: "na", reason: "not run" },
    "log-indices": { status: "na", reason: "not run" },
    "parent-chain": { status: "na", reason: "not run" },
    "sqd-tx-diff": { status: "na", reason: "not run" },
    "sqd-log-diff": { status: "na", reason: "not run" },
  };
}

function logsOfTx(logs: SqdBlock["logs"], txIndex: number): SqdBlock["logs"] {
  return logs.filter((l) => l.transactionIndex === txIndex);
}

export async function validateOneBlock(
  chainId: string,
  blockNumber: number,
): Promise<ValidationReport> {
  const chain = getChain(chainId);
  const start = Date.now();

  // 1. Fetch the ground-truth header + tx/log set from SQD (in parallel with RPCs).
  const sqdPromise = fetchOneBlockFromPortal(chainId, blockNumber).catch((e) => {
    throw new Error(`SQD Portal: ${e?.message ?? e}`);
  });

  const rpcPromises = chain.providers.map((p) =>
    fetchBlockFromProvider(p, blockNumber),
  );

  const [sqd, ...rpcResults] = await Promise.all([sqdPromise, ...rpcPromises]);

  const header = {
    number: sqd.header.number,
    hash: sqd.header.hash,
    parentHash: sqd.header.parentHash,
    transactionsRoot: sqd.header.transactionsRoot,
    receiptsRoot: sqd.header.receiptsRoot,
    logsBloom: sqd.header.logsBloom,
    timestamp: sqd.header.timestamp,
    sqdTxCount: sqd.transactions.length,
    sqdLogCount: sqd.logs.length,
  };

  const providers: ProviderReport[] = [];

  // 2. Build SQD's own report: re-serialize SQD's txs and run the same checks
  //    against the header SQD itself reported. This proves SQD is internally
  //    consistent with the header and gives the user a baseline "green" row.
  providers.push(buildSqdReport(sqd));

  // 3. One report per RPC.
  for (let i = 0; i < chain.providers.length; i++) {
    const cfg = chain.providers[i];
    const r = rpcResults[i];
    providers.push(await buildRpcReport(cfg.id, cfg.label, cfg.url, r, sqd));
  }

  return {
    chain: chain.id,
    blockNumber,
    header,
    providers,
    totalMs: Date.now() - start,
  };
}

function buildSqdReport(sqd: SqdBlock): ProviderReport {
  const checks = emptyChecks();
  const start = Date.now();

  // Re-serialize txs from SQD's decoded fields.
  let rawTxs: string[] = [];
  let rawTxErr: string | null = null;
  try {
    rawTxs = sqd.transactions.map((tx) =>
      serializeRpcTx({
        ...tx,
        gas: toHex(tx.gas),
        gasPrice: tx.gasPrice != null ? toHex(tx.gasPrice) : undefined,
        maxFeePerGas: tx.maxFeePerGas != null ? toHex(tx.maxFeePerGas) : undefined,
        maxPriorityFeePerGas:
          tx.maxPriorityFeePerGas != null ? toHex(tx.maxPriorityFeePerGas) : undefined,
        value: toHex(tx.value),
        nonce: tx.nonce,
        v: tx.v != null ? toHex(tx.v) : undefined,
      }),
    );
  } catch (e: any) {
    rawTxErr = e?.message ?? String(e);
  }

  if (rawTxErr) {
    checks["tx-trie"] = { status: "error", error: rawTxErr };
  } else {
    // defer async work to the caller; we'll resolve synchronously below
  }

  // Build receipts by re-aggregating per-tx status + logs.
  // SQD doesn't expose raw per-receipt bloom, so the receipts-trie check is
  // deliberately skipped for SQD (marked N/A) rather than computed.
  const receipts = null;

  // Kick off the async trie + bloom checks.
  // We can do this synchronously-ish since the caller awaits the whole thing.
  return finalizeChecks({
    providerId: "sqd",
    label: "SQD Portal",
    kind: "sqd",
    startedAt: start,
    rawTxs,
    rawTxErr,
    receipts,
    headerTransactionsRoot: sqd.header.transactionsRoot,
    headerReceiptsRoot: sqd.header.receiptsRoot,
    headerLogsBloom: sqd.header.logsBloom,
    sqd,
    rpcParentHashMatches: undefined, // N/A: SQD is the source of parent hash
    txs: sqd.transactions.map((t) => ({ hash: t.hash })),
  });
}

async function buildRpcReport(
  providerId: string,
  label: string,
  url: string,
  r: Awaited<ReturnType<typeof fetchBlockFromProvider>>,
  sqd: SqdBlock,
): Promise<ProviderReport> {
  if (!r.ok) {
    return {
      providerId,
      label,
      url,
      kind: "rpc",
      ms: r.ms,
      ok: false,
      rateLimited: r.rateLimited,
      error: r.error,
      checks: emptyChecks(),
    };
  }

  const rawTxs: string[] = (r.rawSignedTxs ?? []).filter(
    (x): x is string => !!x,
  );
  const rawTxErr =
    rawTxs.length !== r.block!.transactions.length
      ? `partial raw-tx coverage (${rawTxs.length}/${r.block!.transactions.length})`
      : null;

  const receipts = (r.receipts ?? null) as RpcReceipt[] | null;

  // parent-hash: compare RPC's parentHash to the hash SQD reported for n-1 —
  // but we only have SQD for block n. Instead, cross-check RPC's parentHash
  // against SQD's parentHash for the same block: they must agree. If not,
  // the provider is looking at a different chain or a reorged fork.
  const rpcParentMatches =
    r.block!.parentHash.toLowerCase() === sqd.header.parentHash.toLowerCase();

  return finalizeChecks({
    providerId,
    label,
    url,
    kind: "rpc",
    startedAt: Date.now() - r.ms,
    rawTxs,
    rawTxErr,
    receipts,
    headerTransactionsRoot: r.block!.transactionsRoot,
    headerReceiptsRoot: r.block!.receiptsRoot,
    headerLogsBloom: r.block!.logsBloom,
    sqd,
    rpcParentHashMatches: rpcParentMatches,
    rpcParentHash: r.block!.parentHash,
    txs: r.block!.transactions.map((t: any) => ({ hash: t.hash as HexString })),
    rawTxSource: r.rawTxSource,
  });
}

interface FinalizeArgs {
  providerId: string;
  label: string;
  url?: string;
  kind: "rpc" | "sqd";
  startedAt: number;
  rawTxs: string[];
  rawTxErr: string | null;
  receipts: RpcReceipt[] | null;
  headerTransactionsRoot: HexString;
  headerReceiptsRoot: HexString;
  headerLogsBloom: HexString;
  sqd: SqdBlock;
  rpcParentHashMatches?: boolean;
  rpcParentHash?: HexString;
  txs: Array<{ hash: HexString }>;
  rawTxSource?: "raw-by-hash" | "reserialized";
}

/**
 * Run all six checks synchronously where possible; returns ProviderReport.
 * Caller must await this.
 */
function finalizeChecks(args: FinalizeArgs): ProviderReport {
  const checks = emptyChecks();
  const promises: Array<Promise<void>> = [];

  // tx-trie
  if (args.rawTxErr) {
    checks["tx-trie"] = { status: "error", error: args.rawTxErr };
  } else {
    promises.push(
      verifyTransactionsRoot(args.rawTxs, args.headerTransactionsRoot)
        .then((v) => {
          checks["tx-trie"] = v.ok
            ? { status: "pass" }
            : {
                status: "fail",
                detail: {
                  computed: v.computed,
                  expected: v.expected,
                  firstMismatchNibble: v.firstMismatchNibble,
                  source: args.rawTxSource ?? (args.kind === "sqd" ? "reserialized" : undefined),
                },
              };
        })
        .catch((e) => {
          checks["tx-trie"] = { status: "error", error: String(e?.message ?? e) };
        }),
    );
  }

  // receipts-trie
  if (!args.receipts) {
    checks["receipts-trie"] = {
      status: "na",
      reason:
        args.kind === "sqd"
          ? "SQD does not expose raw receipts; receipts-trie check skipped"
          : "eth_getBlockReceipts unsupported",
    };
  } else {
    promises.push(
      verifyReceiptsRoot(args.receipts, args.headerReceiptsRoot)
        .then((v) => {
          checks["receipts-trie"] = v.ok
            ? { status: "pass" }
            : {
                status: "fail",
                detail: {
                  computed: v.computed,
                  expected: v.expected,
                  firstMismatchNibble: v.firstMismatchNibble,
                },
              };
        })
        .catch((e) => {
          checks["receipts-trie"] = {
            status: "error",
            error: String(e?.message ?? e),
          };
        }),
    );
  }

  // logs-bloom (can be computed from either RPC receipts or SQD logs)
  const bloomInputs: BloomInput[] = args.receipts
    ? args.receipts.flatMap((rc) =>
        rc.logs.map((l) => ({ address: l.address, topics: l.topics })),
      )
    : args.kind === "sqd"
      ? args.sqd.logs.map((l) => ({ address: l.address, topics: l.topics }))
      : [];
  if (args.kind === "rpc" && !args.receipts) {
    checks["logs-bloom"] = {
      status: "na",
      reason: "no receipts; cannot recompute bloom",
    };
  } else {
    const v = verifyLogsBloom(bloomInputs, args.headerLogsBloom);
    checks["logs-bloom"] = v.ok
      ? { status: "pass" }
      : {
          status: "fail",
          detail: {
            computed: v.computed,
            expected: v.expected,
            missingTotal: v.missingBits.length,
            extraTotal: v.extraBits.length,
            missingBits: v.missingBits.slice(0, 32),
            extraBits: v.extraBits.slice(0, 32),
          },
        };
  }

  // log-indices
  const logs = args.receipts
    ? args.receipts.flatMap((rc) =>
        rc.logs.map((l) => ({ logIndex: parseInt(String(l.logIndex), 16) })),
      )
    : args.kind === "sqd"
      ? args.sqd.logs.map((l) => ({ logIndex: l.logIndex }))
      : null;
  if (logs === null) {
    checks["log-indices"] = { status: "na", reason: "no logs available" };
  } else {
    const v = verifyLogIndices(logs);
    checks["log-indices"] = v.ok
      ? { status: "pass" }
      : {
          status: "fail",
          detail: {
            gaps: v.gaps.slice(0, 16),
            duplicates: v.duplicates.slice(0, 16),
            count: v.count,
            max: v.max,
          },
        };
  }

  // parent-chain
  if (args.kind === "sqd") {
    checks["parent-chain"] = {
      status: "na",
      reason:
        "SQD is the reference; parent-hash continuity is verified at ingestion",
    };
  } else if (args.rpcParentHashMatches === true) {
    checks["parent-chain"] = { status: "pass" };
  } else if (args.rpcParentHashMatches === false) {
    checks["parent-chain"] = {
      status: "fail",
      detail: {
        expected: args.sqd.header.parentHash,
        got: args.rpcParentHash,
      },
    };
  }

  // sqd-tx-diff / sqd-log-diff
  if (args.kind === "sqd") {
    checks["sqd-tx-diff"] = {
      status: "na",
      reason: "self",
    };
    checks["sqd-log-diff"] = {
      status: "na",
      reason: "self",
    };
  } else {
    const vTx = crossCheckTxs(
      args.sqd.transactions.map((t) => ({ hash: t.hash })),
      args.txs,
    );
    checks["sqd-tx-diff"] = vTx.ok
      ? { status: "pass" }
      : {
          status: "fail",
          detail: {
            missing: vTx.missing.slice(0, 16),
            extra: vTx.extra.slice(0, 16),
            missingTotal: vTx.missing.length,
            extraTotal: vTx.extra.length,
          },
        };

    if (args.receipts) {
      const rpcLogs = args.receipts.flatMap((rc) =>
        rc.logs.map((l) => ({
          transactionHash: (l.transactionHash ?? ("0x" as HexString)) as HexString,
          logIndex: parseInt(String(l.logIndex), 16),
        })),
      );
      const vLog = crossCheckLogs(
        args.sqd.logs.map((l) => ({
          transactionHash: l.transactionHash,
          logIndex: l.logIndex,
        })),
        rpcLogs,
      );
      checks["sqd-log-diff"] = vLog.ok
        ? { status: "pass" }
        : {
            status: "fail",
            detail: {
              missing: vLog.missing.slice(0, 16),
              extra: vLog.extra.slice(0, 16),
              missingTotal: vLog.missing.length,
              extraTotal: vLog.extra.length,
            },
          };
    } else {
      checks["sqd-log-diff"] = {
        status: "na",
        reason: "no rpc receipts",
      };
    }
  }

  const report: ProviderReport = {
    providerId: args.providerId,
    label: args.label,
    url: args.url,
    kind: args.kind,
    ok: true,
    ms: Date.now() - args.startedAt,
    checks,
    txCount: args.txs.length,
    logCount: args.receipts
      ? args.receipts.reduce((a, r) => a + r.logs.length, 0)
      : args.kind === "sqd"
        ? args.sqd.logs.length
        : undefined,
  };

  // Attach a tail-promise that lets the caller await async check completion.
  (report as any).__wait = Promise.all(promises);
  return report;
}

function toHex(v: bigint | string | number): HexString {
  if (typeof v === "string") {
    if (v.startsWith("0x")) return v as HexString;
    return (`0x${BigInt(v).toString(16)}`) as HexString;
  }
  if (typeof v === "number") return (`0x${v.toString(16)}`) as HexString;
  return (`0x${v.toString(16)}`) as HexString;
}

/**
 * Await all deferred async checks attached to the reports.
 */
export async function finalizeReports(report: ValidationReport): Promise<ValidationReport> {
  await Promise.all(
    report.providers.map((p) => (p as any).__wait ?? Promise.resolve()),
  );
  for (const p of report.providers) delete (p as any).__wait;
  return report;
}

/**
 * Resolve a transaction hash to (chainId, blockNumber) by polling the
 * given chain's providers in parallel until one returns a receipt.
 */
export async function resolveTxToBlock(
  chainId: string,
  txHash: HexString,
): Promise<number | null> {
  const chain = getChain(chainId);
  const calls = chain.providers.map(async (p) => {
    try {
      const r = await fetch(p.url, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          jsonrpc: "2.0",
          id: 1,
          method: "eth_getTransactionByHash",
          params: [txHash],
        }),
      });
      if (!r.ok) return null;
      const j = (await r.json()) as { result?: { blockNumber?: string } };
      const bn = j?.result?.blockNumber;
      return bn ? parseInt(bn, 16) : null;
    } catch {
      return null;
    }
  });
  // Return the first non-null result.
  return await new Promise<number | null>((resolve) => {
    let pending = calls.length;
    for (const p of calls) {
      p.then((v) => {
        if (v != null) resolve(v);
        if (--pending === 0) resolve(null);
      });
    }
  });
}

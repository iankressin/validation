import { PortalClient } from "@subsquid/portal-client";
import { getChain, DEFAULT_CHAIN_ID, type ChainConfig, type HexString } from "../chains";
import { fetchBlockFromProvider } from "../rpc/fetch-block";
import { verifyTransactionsRoot } from "../validate/trie-tx";
import { verifyReceiptsRoot } from "../validate/trie-receipts";
import { verifyLogsBloom } from "../validate/bloom";
import { verifyLogIndices } from "../validate/log-indices";
import { verifyParentChain } from "../validate/parent-chain";
import { crossCheckTxs, crossCheckLogs } from "../validate/crosscheck-sqd";
import { window_ } from "../state/rolling-window";
import { bus } from "../state/broadcast";
import type {
  BlockSnapshot,
  ProviderBlockVerdict,
  CheckKind,
  CheckResult,
} from "../state/rolling-window";

export interface StreamStatus {
  chain: string;
  running: boolean;
  startedAt: number;
  lastBlock?: number;
  lastError?: string;
  sample: number;
}

interface ActiveStream {
  chain: string;
  client: PortalClient;
  abort: AbortController;
  startedAt: number;
  lastBlock?: number;
  lastError?: string;
  sample: number;
  prevHash?: HexString;
}

const g = globalThis as any;
if (!g.__rpcScorecardStreams) g.__rpcScorecardStreams = new Map<string, ActiveStream>();
const streams: Map<string, ActiveStream> = g.__rpcScorecardStreams;

const SAMPLE_DEFAULT = 3;

export async function startChain(chainId: string, sample = SAMPLE_DEFAULT): Promise<StreamStatus> {
  stopChain(chainId);
  const chain = getChain(chainId);
  const client = new PortalClient({ url: chain.portalUrl, headPollInterval: 5_000 });
  const abort = new AbortController();

  const active: ActiveStream = {
    chain: chain.id,
    client,
    abort,
    startedAt: Date.now(),
    sample,
  };
  streams.set(chain.id, active);

  runLoop(active, chain).catch((err) => {
    active.lastError = String(err?.message ?? err);
    bus.publish({ kind: "error", payload: { chain: chain.id, error: active.lastError } });
  });

  return statusOf(active);
}

export function stopChain(chainId: string): void {
  const s = streams.get(chainId);
  if (!s) return;
  s.abort.abort();
  streams.delete(chainId);
}

export function status(chainId: string): StreamStatus | undefined {
  const s = streams.get(chainId);
  return s ? statusOf(s) : undefined;
}

export function activeChains(): string[] {
  return [...streams.keys()];
}

export async function ensureDefaultStarted(): Promise<void> {
  if (streams.has(DEFAULT_CHAIN_ID)) return;
  await startChain(DEFAULT_CHAIN_ID);
}

function statusOf(s: ActiveStream): StreamStatus {
  return {
    chain: s.chain,
    running: !s.abort.signal.aborted,
    startedAt: s.startedAt,
    lastBlock: s.lastBlock,
    lastError: s.lastError,
    sample: s.sample,
  };
}

async function runLoop(active: ActiveStream, chain: ChainConfig): Promise<void> {
  // Start near the finalized head to minimize backfill.
  const finalized = await active.client.getFinalizedHead({ abort: active.abort.signal });
  const fromBlock = finalized ? Math.max(0, finalized.number - 5) : 0;

  // Minimal query: include all blocks, with just the header fields we need.
  // Also include transactions/logs with indexable fields for the cross-check.
  const query = {
    type: "evm" as const,
    fromBlock,
    includeAllBlocks: true,
    fields: {
      block: {
        timestamp: true,
        logsBloom: true,
        transactionsRoot: true,
        receiptsRoot: true,
        stateRoot: true,
      },
      transaction: {
        hash: true,
        transactionIndex: true,
      },
      log: {
        logIndex: true,
        transactionHash: true,
        address: true,
        topics: true,
      },
    },
    transactions: [{} as Record<string, never>],
    logs: [{} as Record<string, never>],
  };

  const stream = active.client.getFinalizedStream(query as any);

  let i = 0;
  for await (const batch of stream) {
    if (active.abort.signal.aborted) break;
    for (const block of batch.blocks) {
      i++;
      if (active.sample > 1 && i % active.sample !== 0) {
        active.lastBlock = block.header.number;
        continue;
      }
      await handleBlock(active, chain, block).catch((err) => {
        active.lastError = String(err?.message ?? err);
      });
    }
  }
}

async function handleBlock(active: ActiveStream, chain: ChainConfig, sqdBlock: any): Promise<void> {
  const header = sqdBlock.header;
  const blockNumber = header.number as number;

  const sqdTxs = (sqdBlock.transactions ?? []) as Array<{ hash: HexString }>;
  const sqdLogs = (sqdBlock.logs ?? []) as Array<{
    transactionHash: HexString;
    logIndex: number;
    address: HexString;
    topics: HexString[];
  }>;

  // Fan out to providers with a reasonable cap on parallelism.
  const results = await Promise.all(
    chain.providers.map((p) => fetchBlockFromProvider(p, blockNumber)),
  );

  const providers: ProviderBlockVerdict[] = [];

  for (const r of results) {
    const pv: ProviderBlockVerdict = {
      providerId: r.providerId,
      label: r.label,
      blockNumber,
      ms: r.ms,
      checks: {
        "tx-trie": { status: "na", reason: "not run" },
        "receipts-trie": { status: "na", reason: "not run" },
        "logs-bloom": { status: "na", reason: "not run" },
        "log-indices": { status: "na", reason: "not run" },
        "parent-chain": { status: "na", reason: "not run" },
        "sqd-tx-diff": { status: "na", reason: "not run" },
        "sqd-log-diff": { status: "na", reason: "not run" },
      },
    };

    if (!r.ok) {
      pv.fatal = {
        kind: r.rateLimited ? "rate-limited" : "fetch-error",
        error: r.error,
      };
      providers.push(pv);
      continue;
    }

    // tx-trie
    try {
      const raws = (r.rawSignedTxs ?? []).filter((x): x is string => !!x);
      if (raws.length !== r.block!.transactions.length) {
        pv.checks["tx-trie"] = {
          status: "fail",
          detail: { reason: "partial raw tx availability", missing: r.block!.transactions.length - raws.length },
        };
      } else {
        const v = await verifyTransactionsRoot(raws, r.block!.transactionsRoot);
        pv.checks["tx-trie"] = v.ok
          ? { status: "pass" }
          : { status: "fail", detail: { computed: v.computed, expected: v.expected, firstMismatchNibble: v.firstMismatchNibble, source: r.rawTxSource } };
      }
    } catch (e: any) {
      pv.checks["tx-trie"] = { status: "error", error: String(e?.message ?? e) };
    }

    // receipts-trie
    if (!r.receipts) {
      pv.checks["receipts-trie"] = { status: "na", reason: "eth_getBlockReceipts unsupported" };
    } else {
      try {
        const v = await verifyReceiptsRoot(r.receipts as any, r.block!.receiptsRoot);
        pv.checks["receipts-trie"] = v.ok
          ? { status: "pass" }
          : { status: "fail", detail: { computed: v.computed, expected: v.expected, firstMismatchNibble: v.firstMismatchNibble } };
      } catch (e: any) {
        pv.checks["receipts-trie"] = { status: "error", error: String(e?.message ?? e) };
      }
    }

    // logs bloom: compute from the provider's own receipts (or logs from receipts)
    if (!r.receipts) {
      pv.checks["logs-bloom"] = { status: "na", reason: "no receipts to recompute bloom from" };
    } else {
      const bloomInputs = r.receipts.flatMap((rc) =>
        rc.logs.map((l) => ({ address: l.address, topics: l.topics })),
      );
      const v = verifyLogsBloom(bloomInputs, r.block!.logsBloom);
      pv.checks["logs-bloom"] = v.ok
        ? { status: "pass" }
        : { status: "fail", detail: { missingBits: v.missingBits.slice(0, 32), extraBits: v.extraBits.slice(0, 32), missingTotal: v.missingBits.length, extraTotal: v.extraBits.length } };
    }

    // log-indices
    if (!r.receipts) {
      pv.checks["log-indices"] = { status: "na", reason: "no receipts" };
    } else {
      const logs = r.receipts.flatMap((rc) =>
        rc.logs.map((l) => ({ logIndex: parseInt(l.logIndex, 16) })),
      );
      const v = verifyLogIndices(logs);
      pv.checks["log-indices"] = v.ok
        ? { status: "pass" }
        : { status: "fail", detail: { gaps: v.gaps.slice(0, 16), duplicates: v.duplicates.slice(0, 16), count: v.count, max: v.max } };
    }

    // parent-chain: consult our rolling window for the prior provider block
    const window = window_.getSnapshots(chain.id);
    const prior = window[window.length - 1];
    if (!prior || prior.header.number + 1 !== blockNumber) {
      pv.checks["parent-chain"] = { status: "na", reason: "no contiguous prior block" };
    } else {
      const ok = r.block!.parentHash.toLowerCase() === prior.header.hash.toLowerCase();
      pv.checks["parent-chain"] = ok
        ? { status: "pass" }
        : { status: "fail", detail: { expected: prior.header.hash, got: r.block!.parentHash } };
    }

    // crosscheck with SQD
    const rpcTxs = r.block!.transactions.map((t: any) => ({ hash: t.hash as HexString }));
    const vTx = crossCheckTxs(
      sqdTxs.map((t) => ({ hash: t.hash })),
      rpcTxs,
    );
    pv.checks["sqd-tx-diff"] = vTx.ok
      ? { status: "pass" }
      : { status: "fail", detail: { missing: vTx.missing.slice(0, 8), extra: vTx.extra.slice(0, 8), missingTotal: vTx.missing.length, extraTotal: vTx.extra.length } };

    if (r.receipts) {
      const rpcLogs = r.receipts.flatMap((rc) =>
        rc.logs.map((l) => ({ transactionHash: l.transactionHash, logIndex: parseInt(l.logIndex, 16) })),
      );
      const vLog = crossCheckLogs(
        sqdLogs.map((l) => ({ transactionHash: l.transactionHash, logIndex: l.logIndex })),
        rpcLogs,
      );
      pv.checks["sqd-log-diff"] = vLog.ok
        ? { status: "pass" }
        : { status: "fail", detail: { missing: vLog.missing.slice(0, 8), extra: vLog.extra.slice(0, 8), missingTotal: vLog.missing.length, extraTotal: vLog.extra.length } };
    } else {
      pv.checks["sqd-log-diff"] = { status: "na", reason: "no rpc receipts" };
    }

    providers.push(pv);
  }

  const snapshot: BlockSnapshot = {
    chain: chain.id,
    header: {
      number: blockNumber,
      hash: header.hash,
      parentHash: header.parentHash,
      transactionsRoot: header.transactionsRoot,
      receiptsRoot: header.receiptsRoot,
      logsBloom: header.logsBloom,
      timestamp: header.timestamp,
      sqdTxCount: sqdTxs.length,
      sqdLogCount: sqdLogs.length,
    },
    providers,
  };

  window_.push(chain.id, snapshot);
  active.lastBlock = blockNumber;
  active.prevHash = header.hash;
  bus.publish({ kind: "verdict", payload: snapshot });
}

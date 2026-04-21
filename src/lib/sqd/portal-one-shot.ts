import { PortalClient } from "@subsquid/portal-client";
import { getChain, type HexString } from "../chains";

export interface SqdBlock {
  header: {
    number: number;
    hash: HexString;
    parentHash: HexString;
    transactionsRoot: HexString;
    receiptsRoot: HexString;
    logsBloom: HexString;
    timestamp: number;
  };
  transactions: Array<{
    transactionIndex: number;
    hash: HexString;
    from?: HexString;
    to?: HexString;
    gas: bigint | string;
    gasPrice?: bigint | string;
    maxFeePerGas?: bigint | string;
    maxPriorityFeePerGas?: bigint | string;
    input: HexString;
    nonce: number;
    value: bigint | string;
    v?: bigint | string;
    r?: HexString;
    s?: HexString;
    yParity?: number;
    chainId?: number;
    type: number;
    status?: number;
    cumulativeGasUsed?: bigint | string;
  }>;
  logs: Array<{
    logIndex: number;
    transactionIndex: number;
    transactionHash: HexString;
    address: HexString;
    topics: HexString[];
    data: HexString;
  }>;
}

/**
 * One-shot fetch: stream a single block from the SQD Portal's finalized
 * stream and return its header + tx/log payload.
 *
 * Set fromBlock = toBlock = N; the stream terminates as soon as that
 * block ships. If the block isn't finalized yet, the Portal returns
 * no-data; we bail after `timeoutMs`.
 */
export async function fetchOneBlockFromPortal(
  chainId: string,
  blockNumber: number,
  opts: { timeoutMs?: number } = {},
): Promise<SqdBlock> {
  const chain = getChain(chainId);
  const client = new PortalClient({ url: chain.portalUrl, headPollInterval: 2_000 });

  const abort = new AbortController();
  const to = setTimeout(() => abort.abort(), opts.timeoutMs ?? 20_000);

  const query = {
    type: "evm" as const,
    fromBlock: blockNumber,
    toBlock: blockNumber,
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
        transactionIndex: true,
        hash: true,
        from: true,
        to: true,
        gas: true,
        gasPrice: true,
        maxFeePerGas: true,
        maxPriorityFeePerGas: true,
        input: true,
        nonce: true,
        value: true,
        v: true,
        r: true,
        s: true,
        yParity: true,
        chainId: true,
        type: true,
        status: true,
        cumulativeGasUsed: true,
      },
      log: {
        logIndex: true,
        transactionIndex: true,
        transactionHash: true,
        address: true,
        topics: true,
        data: true,
      },
    },
    transactions: [{} as Record<string, never>],
    logs: [{} as Record<string, never>],
  };

  try {
    const stream = client.getFinalizedStream(query as any);
    for await (const batch of stream) {
      if (abort.signal.aborted) break;
      for (const block of batch.blocks) {
        if (block.header.number === blockNumber) {
          return block as unknown as SqdBlock;
        }
      }
    }
    throw new Error(
      `SQD Portal returned no block #${blockNumber} (may not be finalized yet)`,
    );
  } finally {
    clearTimeout(to);
    abort.abort();
  }
}

/**
 * Resolve the latest finalized block number via the Portal.
 */
export async function latestFinalizedBlock(chainId: string): Promise<number> {
  const chain = getChain(chainId);
  const client = new PortalClient({ url: chain.portalUrl });
  const head = await client.getFinalizedHead();
  if (!head) throw new Error("SQD Portal did not return a finalized head");
  return head.number;
}

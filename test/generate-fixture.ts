/**
 * One-shot script: fetch a real Ethereum mainnet block + raw signed txs +
 * receipts from a public RPC and persist as test/fixtures/eth-<n>.json.
 *
 * Run: pnpm tsx test/generate-fixture.ts [blockNumber]
 * Default: 0x13ab3e4 (block 20,624,868 — chosen for modest size with mixed tx types).
 */
import { writeFileSync, mkdirSync } from "node:fs";
import { resolve, dirname } from "node:path";

const RPCS = [
  "https://ethereum-rpc.publicnode.com",
  "https://eth.llamarpc.com",
  "https://rpc.ankr.com/eth",
  "https://cloudflare-eth.com",
];

type JsonRpcResult<T> = { jsonrpc: "2.0"; id: number; result?: T; error?: any };

async function rpc<T>(url: string, method: string, params: any[]): Promise<T> {
  const r = await fetch(url, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }),
  });
  if (!r.ok) throw new Error(`${method} ${url}: HTTP ${r.status}`);
  const j = (await r.json()) as JsonRpcResult<T>;
  if (j.error) throw new Error(`${method} ${url}: ${JSON.stringify(j.error)}`);
  return j.result as T;
}

async function tryOnSeveral<T>(method: string, params: any[]): Promise<T> {
  let lastErr: unknown;
  for (const url of RPCS) {
    try {
      return await rpc<T>(url, method, params);
    } catch (e) {
      lastErr = e;
    }
  }
  throw lastErr;
}

async function main() {
  const n = process.argv[2] ?? "0x13ab3e4";
  const hex = n.startsWith("0x") ? n : "0x" + BigInt(n).toString(16);

  console.log(`Fetching block ${hex}…`);
  const block: any = await tryOnSeveral("eth_getBlockByNumber", [hex, true]);

  if (!block) throw new Error("block not found");

  console.log(
    `Block ${parseInt(block.number, 16)} hash=${block.hash} txs=${block.transactions.length}`,
  );

  console.log("Fetching raw signed transactions…");
  const rawTxs: string[] = [];
  for (let i = 0; i < block.transactions.length; i++) {
    const tx = block.transactions[i];
    const raw = await tryOnSeveral<string>("eth_getRawTransactionByHash", [tx.hash]);
    rawTxs.push(raw);
    if ((i + 1) % 25 === 0) console.log(`  ${i + 1}/${block.transactions.length}`);
  }

  console.log("Fetching receipts via eth_getBlockReceipts…");
  const receipts: any[] = await tryOnSeveral("eth_getBlockReceipts", [hex]);

  const out = {
    source: "public RPC fixture",
    block,
    rawTxs,
    receipts,
  };
  const path = resolve(
    process.cwd(),
    `test/fixtures/eth-${parseInt(block.number, 16)}.json`,
  );
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, JSON.stringify(out, null, 2));
  console.log(`Wrote ${path} (${(JSON.stringify(out).length / 1024).toFixed(1)} KiB)`);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});

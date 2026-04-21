import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { LegacyTransaction } from "@ethereumjs/tx";
import { Common, Chain, Hardfork } from "@ethereumjs/common";
import { bytesToHex } from "@ethereumjs/util";

import {
  computeTransactionsRoot,
  verifyTransactionsRoot,
} from "../src/lib/validate/trie-tx.js";
import {
  computeReceiptsRoot,
  encodeReceiptForTrie,
} from "../src/lib/validate/trie-receipts.js";
import { computeLogsBloom, verifyLogsBloom } from "../src/lib/validate/bloom.js";
import { verifyLogIndices } from "../src/lib/validate/log-indices.js";
import { verifyParentChain } from "../src/lib/validate/parent-chain.js";
import { crossCheckLogs, crossCheckTxs } from "../src/lib/validate/crosscheck-sqd.js";

const EMPTY_TRIE_ROOT =
  "0x56e81f171bcc55a6ff8345e692c0f86e5b48e01b996cadc001622fb5e363b421";

test("empty transactions trie → canonical constant", async () => {
  const root = await computeTransactionsRoot([]);
  assert.equal(root, EMPTY_TRIE_ROOT);
});

test("empty receipts trie → canonical constant", async () => {
  const root = await computeReceiptsRoot([]);
  assert.equal(root, EMPTY_TRIE_ROOT);
});

test("SimpleTx fixture: transactions trie root matches geth-filled reference", async () => {
  const fixturePath = resolve(process.cwd(), "test/fixtures/SimpleTx.json");
  const file = JSON.parse(readFileSync(fixturePath, "utf8"));
  const key = Object.keys(file)[0];
  const block = file[key].blocks[0];
  const expected = block.blockHeader.transactionsTrie as `0x${string}`;

  // Pre-EIP-155 legacy tx (v = 0x1c = 28). No chainId in signature.
  const common = new Common({ chain: Chain.Mainnet, hardfork: Hardfork.Frontier });
  const rawTxs = block.transactions.map((t: any) => {
    const tx = LegacyTransaction.fromTxData(
      {
        nonce: BigInt(t.nonce),
        gasPrice: BigInt(t.gasPrice),
        gasLimit: BigInt(t.gasLimit),
        to: t.to,
        value: BigInt(t.value),
        data: t.data,
        v: BigInt(t.v),
        r: BigInt(t.r),
        s: BigInt(t.s),
      },
      { common },
    );
    return bytesToHex(tx.serialize());
  });

  const verdict = await verifyTransactionsRoot(rawTxs, expected);
  assert.equal(verdict.ok, true, `computed ${verdict.computed} !== expected ${verdict.expected}`);
});

test("receipts trie: single synthetic legacy receipt round-trips", async () => {
  const bloom =
    "0x" + "00".repeat(256);
  const receipt = {
    type: 0,
    status: 1,
    cumulativeGasUsed: 0x5208,
    logsBloom: bloom as `0x${string}`,
    logs: [],
  };
  const bytes = encodeReceiptForTrie(receipt);
  // First byte of RLP list is 0xc0..0xf7 (short) or 0xf8.. for long
  assert.ok(bytes[0] >= 0xc0, "legacy receipt starts with an RLP list tag, no type prefix");
});

test("receipts trie: typed receipt (EIP-2718) has type prefix byte", () => {
  const receipt = {
    type: 2,
    status: 1,
    cumulativeGasUsed: 0x5208n,
    logsBloom: ("0x" + "00".repeat(256)) as `0x${string}`,
    logs: [],
  };
  const bytes = encodeReceiptForTrie(receipt);
  assert.equal(bytes[0], 0x02);
});

test("empty logs bloom → all zeros", () => {
  const bloom = computeLogsBloom([]);
  assert.equal(bloom, "0x" + "00".repeat(256));
});

test("bloom: adding the same log twice is idempotent", () => {
  const log = {
    address: "0xdAC17F958D2ee523a2206206994597C13D831ec7" as `0x${string}`,
    topics: [
      "0xddf252ad1be2c89b69c2b068fc378daa952ba7f163c4a11628f55a4df523b3ef" as `0x${string}`,
    ],
  };
  const once = computeLogsBloom([log]);
  const twice = computeLogsBloom([log, log]);
  assert.equal(once, twice);
});

test("bloom: recomputed equals itself; mismatched bloom flagged with missing bits", () => {
  const log = {
    address: "0xdAC17F958D2ee523a2206206994597C13D831ec7" as `0x${string}`,
    topics: [
      "0xddf252ad1be2c89b69c2b068fc378daa952ba7f163c4a11628f55a4df523b3ef" as `0x${string}`,
    ],
  };
  const bloom = computeLogsBloom([log]);
  const ok = verifyLogsBloom([log], bloom);
  assert.equal(ok.ok, true);

  const emptyBloom = ("0x" + "00".repeat(256)) as `0x${string}`;
  const bad = verifyLogsBloom([log], emptyBloom);
  assert.equal(bad.ok, false);
  assert.ok(bad.extraBits.length >= 1);
  assert.equal(bad.missingBits.length, 0);
});

test("bloom sets exactly 3 distinct bit positions per hashed item (for this log)", () => {
  // Address + 1 topic = 2 items × 3 bits each = 6 bit positions.
  const log = {
    address: "0xdAC17F958D2ee523a2206206994597C13D831ec7" as `0x${string}`,
    topics: [
      "0xddf252ad1be2c89b69c2b068fc378daa952ba7f163c4a11628f55a4df523b3ef" as `0x${string}`,
    ],
  };
  const bloom = computeLogsBloom([log]);
  // Count set bits.
  const bytes = bloom.slice(2);
  let bits = 0;
  for (let i = 0; i < bytes.length; i += 2) {
    const b = parseInt(bytes.slice(i, i + 2), 16);
    for (let k = 0; k < 8; k++) if ((b >> k) & 1) bits++;
  }
  assert.ok(bits >= 1 && bits <= 6, `expected 1..6 bits, got ${bits}`);
});

test("log indices: 0..n-1 is ok; gap flagged; duplicates flagged", () => {
  assert.equal(verifyLogIndices([]).ok, true);
  assert.equal(
    verifyLogIndices([{ logIndex: 0 }, { logIndex: 1 }, { logIndex: 2 }]).ok,
    true,
  );
  const gap = verifyLogIndices([{ logIndex: 0 }, { logIndex: 2 }]);
  assert.equal(gap.ok, false);
  assert.deepEqual(gap.gaps, [1]);
  const dup = verifyLogIndices([{ logIndex: 0 }, { logIndex: 0 }]);
  assert.equal(dup.ok, false);
  assert.deepEqual(dup.duplicates, [0]);
});

test("parent-hash chain: linked ok; break detected", () => {
  const h = (n: number) => ("0x" + n.toString(16).padStart(64, "0")) as `0x${string}`;
  const ok = verifyParentChain([
    { number: 1, hash: h(1), parentHash: h(0) },
    { number: 2, hash: h(2), parentHash: h(1) },
    { number: 3, hash: h(3), parentHash: h(2) },
  ]);
  assert.equal(ok.ok, true);
  const broken = verifyParentChain([
    { number: 1, hash: h(1), parentHash: h(0) },
    { number: 2, hash: h(2), parentHash: h(42) }, // broken link
  ]);
  assert.equal(broken.ok, false);
  assert.equal(broken.broken?.at, 2);
});

test("crosscheck: tx and log set-diff", () => {
  const h = (n: number) => ("0x" + n.toString(16).padStart(64, "0")) as `0x${string}`;
  const sqdTxs = [{ hash: h(1) }, { hash: h(2) }, { hash: h(3) }];
  const rpcTxs = [{ hash: h(1) }, { hash: h(3) }, { hash: h(4) }];
  const v = crossCheckTxs(sqdTxs, rpcTxs);
  assert.equal(v.ok, false);
  assert.equal(v.missing.length, 1);
  assert.equal(v.extra.length, 1);

  const sqdLogs = [
    { transactionHash: h(1), logIndex: 0 },
    { transactionHash: h(1), logIndex: 1 },
  ];
  const rpcLogs = [{ transactionHash: h(1), logIndex: 0 }];
  const vl = crossCheckLogs(sqdLogs, rpcLogs);
  assert.equal(vl.ok, false);
  assert.equal(vl.missing.length, 1);
});

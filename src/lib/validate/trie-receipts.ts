import { Trie } from "@ethereumjs/trie";
import { RLP } from "@ethereumjs/rlp";
import { hexToBytes, bytesToHex } from "@ethereumjs/util";

export type HexString = `0x${string}`;

export interface ReceiptLog {
  address: HexString;
  topics: HexString[];
  data: HexString;
  // Optional fields passed through by JSON-RPC; unused by trie encoding but
  // retained on the type so callers don't need to narrow.
  logIndex?: HexString | number;
  transactionHash?: HexString;
}

export interface RpcReceipt {
  type?: HexString | number;
  status?: HexString | number;
  cumulativeGasUsed: HexString | bigint | number;
  logsBloom: HexString;
  logs: ReceiptLog[];
}

function toInt(v: HexString | number | bigint | undefined): number {
  if (v == null) return 0;
  if (typeof v === "number") return v;
  if (typeof v === "bigint") return Number(v);
  return parseInt(v, 16);
}

function toBigInt(v: HexString | number | bigint): bigint {
  if (typeof v === "bigint") return v;
  if (typeof v === "number") return BigInt(v);
  return BigInt(v);
}

function rlpIntToBytes(n: number | bigint): Uint8Array {
  const b = typeof n === "bigint" ? n : BigInt(n);
  if (b === 0n) return new Uint8Array([]);
  let hex = b.toString(16);
  if (hex.length % 2) hex = "0" + hex;
  return hexToBytes(`0x${hex}`);
}

/**
 * Encode a receipt into the exact bytes that go into the receipts trie as a
 * leaf value. Post-Byzantium:
 *   legacy:  RLP([status, cumulativeGasUsed, logsBloom, logs])
 *   typed:   <type byte> || RLP([status, cumulativeGasUsed, logsBloom, logs])
 */
export function encodeReceiptForTrie(r: RpcReceipt): Uint8Array {
  const status = toInt(r.status);
  const cumGas = toBigInt(r.cumulativeGasUsed);
  const bloom = hexToBytes(r.logsBloom);

  const logs = r.logs.map((log) => {
    const addr = hexToBytes(log.address);
    const topics = log.topics.map((t) => hexToBytes(t));
    const data = hexToBytes(log.data);
    return [addr, topics, data];
  });

  const payload: any = [rlpIntToBytes(status), rlpIntToBytes(cumGas), bloom, logs];
  const body = RLP.encode(payload);

  const type = toInt(r.type);
  if (!type) return body;

  const out = new Uint8Array(1 + body.length);
  out[0] = type;
  out.set(body, 1);
  return out;
}

export async function computeReceiptsRoot(
  receipts: RpcReceipt[],
): Promise<HexString> {
  const trie = new Trie();
  for (let i = 0; i < receipts.length; i++) {
    const key = RLP.encode(i);
    const value = encodeReceiptForTrie(receipts[i]);
    await trie.put(key, value);
  }
  return bytesToHex(trie.root()) as HexString;
}

export type TrieVerdict =
  | { ok: true; computed: HexString; expected: HexString }
  | { ok: false; computed: HexString; expected: HexString; firstMismatchNibble: number };

export async function verifyReceiptsRoot(
  receipts: RpcReceipt[],
  expectedRoot: HexString,
): Promise<TrieVerdict> {
  const computed = (await computeReceiptsRoot(receipts)).toLowerCase() as HexString;
  const exp = expectedRoot.toLowerCase() as HexString;
  if (computed === exp) return { ok: true, computed, expected: exp };
  return { ok: false, computed, expected: exp, firstMismatchNibble: firstDiff(computed, exp) };
}

function firstDiff(a: string, b: string): number {
  const aa = a.startsWith("0x") ? a.slice(2) : a;
  const bb = b.startsWith("0x") ? b.slice(2) : b;
  const n = Math.min(aa.length, bb.length);
  for (let i = 0; i < n; i++) if (aa[i] !== bb[i]) return i;
  return n;
}

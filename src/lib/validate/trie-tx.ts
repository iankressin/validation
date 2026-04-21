import { Trie } from "@ethereumjs/trie";
import { RLP } from "@ethereumjs/rlp";
import { hexToBytes, bytesToHex } from "@ethereumjs/util";

export type HexString = `0x${string}`;

function normalizeRaw(raw: string): Uint8Array {
  const h = raw.startsWith("0x") ? raw.slice(2) : raw;
  return hexToBytes(`0x${h}`);
}

/**
 * Rebuild the transactions MPT from an ordered array of raw, signed
 * transaction bytes (RLP for legacy; type || RLP(payload) for typed).
 */
export async function computeTransactionsRoot(
  rawSignedTxs: string[],
): Promise<HexString> {
  const trie = new Trie();
  for (let i = 0; i < rawSignedTxs.length; i++) {
    const key = RLP.encode(i);
    const value = normalizeRaw(rawSignedTxs[i]);
    await trie.put(key, value);
  }
  const root = trie.root();
  return bytesToHex(root) as HexString;
}

export type TrieVerdict =
  | { ok: true; computed: HexString; expected: HexString }
  | { ok: false; computed: HexString; expected: HexString; firstMismatchNibble: number };

export async function verifyTransactionsRoot(
  rawSignedTxs: string[],
  expectedRoot: HexString,
): Promise<TrieVerdict> {
  const computed = await computeTransactionsRoot(rawSignedTxs);
  const exp = expectedRoot.toLowerCase() as HexString;
  const got = computed.toLowerCase() as HexString;
  if (exp === got) return { ok: true, computed: got, expected: exp };
  return { ok: false, computed: got, expected: exp, firstMismatchNibble: firstDiff(got, exp) };
}

function firstDiff(a: string, b: string): number {
  const aa = a.startsWith("0x") ? a.slice(2) : a;
  const bb = b.startsWith("0x") ? b.slice(2) : b;
  const n = Math.min(aa.length, bb.length);
  for (let i = 0; i < n; i++) if (aa[i] !== bb[i]) return i;
  return n;
}

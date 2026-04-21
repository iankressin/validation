import { hexToBytes, bytesToHex } from "@ethereumjs/util";
import { keccak_256 } from "@noble/hashes/sha3";

const keccak256 = (b: Uint8Array): Uint8Array => keccak_256(b);

export type HexString = `0x${string}`;

const BLOOM_BYTES = 256; // 2048 bits

/**
 * Geth-compatible bloom9: for each item, take keccak256, then consume three
 * uint16 big-endian pairs from the first 6 bytes. For each pair, mask to
 * 11 bits (pair & 0x7ff) and set that bit in the 2048-bit filter.
 *
 * Bit indexing matches EIP-7: bit `b` corresponds to the byte at position
 * BLOOM_BYTES - 1 - floor(b / 8), with mask (1 << (b % 8)).
 */
function addToBloom(bloom: Uint8Array, item: Uint8Array): void {
  const h = keccak256(item);
  for (let i = 0; i < 3; i++) {
    const pair = (h[2 * i] << 8) | h[2 * i + 1];
    const bit = pair & 0x7ff; // 11 bits
    const byteIndex = BLOOM_BYTES - 1 - (bit >> 3);
    const bitMask = 1 << (bit & 7);
    bloom[byteIndex] |= bitMask;
  }
}

export interface BloomInput {
  address: HexString;
  topics: HexString[];
}

export function computeLogsBloom(logs: BloomInput[]): HexString {
  const bloom = new Uint8Array(BLOOM_BYTES);
  for (const log of logs) {
    addToBloom(bloom, hexToBytes(log.address));
    for (const topic of log.topics) {
      addToBloom(bloom, hexToBytes(topic));
    }
  }
  return bytesToHex(bloom) as HexString;
}

export interface BloomBitDiff {
  bitIndex: number;
  inComputed: boolean;
  inExpected: boolean;
}

export interface BloomVerdict {
  ok: boolean;
  computed: HexString;
  expected: HexString;
  missingBits: number[]; // expected set, computed not (=> RPC under-reported logs)
  extraBits: number[]; // computed set, expected not (=> RPC added spurious logs)
}

function readBit(bytes: Uint8Array, bit: number): boolean {
  const byteIndex = BLOOM_BYTES - 1 - (bit >> 3);
  const mask = 1 << (bit & 7);
  return (bytes[byteIndex] & mask) !== 0;
}

export function verifyLogsBloom(
  logs: BloomInput[],
  expectedBloomHex: HexString,
): BloomVerdict {
  const computedHex = computeLogsBloom(logs);
  const computed = hexToBytes(computedHex);
  const expected = hexToBytes(expectedBloomHex);

  const missing: number[] = [];
  const extra: number[] = [];

  if (expected.length !== BLOOM_BYTES || computed.length !== BLOOM_BYTES) {
    return {
      ok: false,
      computed: computedHex,
      expected: expectedBloomHex,
      missingBits: [],
      extraBits: [],
    };
  }

  for (let b = 0; b < BLOOM_BYTES * 8; b++) {
    const c = readBit(computed, b);
    const e = readBit(expected, b);
    if (c && !e) extra.push(b);
    else if (!c && e) missing.push(b);
  }

  return {
    ok: missing.length === 0 && extra.length === 0,
    computed: computedHex,
    expected: expectedBloomHex,
    missingBits: missing,
    extraBits: extra,
  };
}

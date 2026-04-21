export type HexString = `0x${string}`;

export interface BlockRef {
  number: number;
  hash: HexString;
  parentHash: HexString;
}

export interface ParentChainVerdict {
  ok: boolean;
  broken?: { at: number; expected: HexString; got: HexString };
}

/**
 * Verify every block's parentHash matches the prior block's hash in the
 * given ordered sequence. Returns the first break, if any.
 */
export function verifyParentChain(blocks: BlockRef[]): ParentChainVerdict {
  for (let i = 1; i < blocks.length; i++) {
    const prev = blocks[i - 1];
    const cur = blocks[i];
    if (cur.parentHash.toLowerCase() !== prev.hash.toLowerCase()) {
      return {
        ok: false,
        broken: { at: cur.number, expected: prev.hash, got: cur.parentHash },
      };
    }
  }
  return { ok: true };
}

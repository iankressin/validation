export type HexString = `0x${string}`;

export interface TxRef {
  hash: HexString;
}

export interface LogRef {
  transactionHash: HexString;
  logIndex: number;
}

export interface SetDiffVerdict {
  ok: boolean;
  missing: string[]; // in sqd, not in rpc
  extra: string[]; // in rpc, not in sqd
  sqdCount: number;
  rpcCount: number;
}

export function crossCheckTxs(sqd: TxRef[], rpc: TxRef[]): SetDiffVerdict {
  const s = new Set(sqd.map((t) => t.hash.toLowerCase()));
  const r = new Set(rpc.map((t) => t.hash.toLowerCase()));
  const missing = [...s].filter((x) => !r.has(x));
  const extra = [...r].filter((x) => !s.has(x));
  return {
    ok: missing.length === 0 && extra.length === 0,
    missing,
    extra,
    sqdCount: s.size,
    rpcCount: r.size,
  };
}

function logKey(l: LogRef): string {
  return `${l.transactionHash.toLowerCase()}#${l.logIndex}`;
}

export function crossCheckLogs(sqd: LogRef[], rpc: LogRef[]): SetDiffVerdict {
  const s = new Set(sqd.map(logKey));
  const r = new Set(rpc.map(logKey));
  const missing = [...s].filter((x) => !r.has(x));
  const extra = [...r].filter((x) => !s.has(x));
  return {
    ok: missing.length === 0 && extra.length === 0,
    missing,
    extra,
    sqdCount: s.size,
    rpcCount: r.size,
  };
}

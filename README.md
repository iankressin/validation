# RPC Scorecard

A live dashboard that catches public Ethereum RPC providers either passing or
failing the cryptographic commitments they themselves hand out.

For every finalized block streamed from the **SQD Portal** (via
`@subsquid/portal-client`), the app fans out a parallel request to a fleet of
public RPC endpoints, rebuilds the Merkle Patricia Trie roots + logs bloom
filter locally in Node, and compares them back against the header each
provider returned. Any mismatch is a provable lie — the header is what
consensus signed, and the math is deterministic.

This turns the central claim of SQD's [blog post on RPC validation][1] into
something you can watch, click, and use to rank public infrastructure.

[1]: https://blog.sqd.dev/ — "Most data infrastructure in crypto ultimately reads from an RPC node…"

## What gets checked per block, per provider

| # | Check | How |
|---|-------|-----|
| 1 | **Transactions trie** | Rebuild MPT over the RPC's raw signed transaction bytes; compare to `header.transactionsRoot` |
| 2 | **Receipts trie** | Rebuild MPT over `eth_getBlockReceipts`; compare to `header.receiptsRoot` |
| 3 | **Logs bloom** | Port of go-ethereum `bloom9.go`; byte-compare recomputed 2048-bit filter to `header.logsBloom` |
| 4 | **Log-index continuity** | Log indices must be `0..N` with no gaps — a hole proves a dropped log |
| 5 | **Parent-hash chain** | This provider's `parentHash` for block _n_ must equal the prior block's hash reported by SQD |
| 6 | **Tx set vs SQD** | Cross-check: RPC's tx-hash set equals SQD's validated set |
| 7 | **Log set vs SQD** | Cross-check: RPC's `(txHash, logIndex)` set equals SQD's validated set |

Checks 1–4 are _self-consistent_: an RPC that handed you its own header is
caught by rebuilding the commitments from its own payload. Checks 6–7 are
_cross-referenced_: even a self-consistent RPC is flagged if its view
diverges from SQD's finalized, independently-validated stream.

## Architecture

```
      ┌──────────────────────────┐
      │      SQD Portal          │  (validated ingestion)
      └────────────┬─────────────┘
                   │ streaming
                   ▼
        ┌─────────────────────┐
        │  portal-stream.ts   │  singleton, survives HMR,
        │  (instrumentation)  │  emits per-block events
        └──────────┬──────────┘
                   │  fan-out
          ┌────────┼────────┐
          ▼        ▼        ▼  …
        ┌────┐  ┌────┐   ┌────┐
        │RPC1│  │RPC2│ … │RPCN│   fetch-block.ts + p-limit
        └─┬──┘  └─┬──┘   └─┬──┘
          │       │        │
          ▼       ▼        ▼
        ┌────────────────────┐
        │  validate/*        │  trie-tx, trie-receipts, bloom,
        │                    │  log-indices, parent-chain
        └─────────┬──────────┘
                  │
                  ▼
        ┌────────────────────┐        ┌────────────────┐
        │  rolling-window    │ ─────▶ │   bus (SSE)    │
        │  (200 blocks/chain)│        └───────┬────────┘
        └────────────────────┘                │
                                              ▼
                                       /api/stream → browser
                                       /api/providers
                                       /api/chain
                                       /api/block/[chain]/[n]
```

Key files:

- `src/lib/validate/*` — pure, unit-tested primitives (trie, bloom, indices, chain, diff).
- `src/lib/rpc/fetch-block.ts` — `viem`-style JSON-RPC fan-out, per-provider `p-limit`, 429 handling.
- `src/lib/rpc/raw-tx.ts` — fallback that re-serializes typed txs via `@ethereumjs/tx` when `eth_getRawTransactionByHash` is unavailable.
- `src/lib/sqd/portal-stream.ts` — singleton PortalClient, orchestrator, per-block verdict builder.
- `src/lib/state/rolling-window.ts` — in-memory ring buffer + leaderboard projection.
- `src/lib/state/broadcast.ts` — EventEmitter bus that feeds the SSE endpoint.
- `src/app/api/stream/route.ts` — SSE (`text/event-stream`), replays recent, subscribes to bus.
- `src/app/page.tsx` — dashboard with `ChainPicker`, `Leaderboard`, `LiveFeed`.
- `src/app/block/[chain]/[number]/page.tsx` — forensic drilldown.

## UI

- **Live feed**: newest finalized block streams in; per-provider check grid.
- **Leaderboard**: providers ranked by correctness score over the rolling window.
- **Forensic view**: click any cell; see
  - a **root-diff strip** (64-nibble hash, divergent nibbles in red),
  - a **2048-bit bloom heatmap** (green = both set, red = RPC under-reported, yellow = RPC over-reported),
  - a **log-index timeline** with gaps and duplicates highlighted.

## Running

Requirements: Node ≥ 20, pnpm ≥ 8.

```bash
pnpm install
pnpm test        # runs 12 unit tests; SimpleTx Ethereum-tests fixture
pnpm dev         # http://localhost:3000
```

`pnpm test` cross-checks the transactions-trie code against a block from
[ethereum/tests][3]'s `SimpleTx` vector — a block whose `transactionsTrie`
was filled by geth. If that test passes, the MPT code is byte-compatible
with a real Ethereum client.

[3]: https://github.com/ethereum/tests/

## Deploy

Self-hosted Node (Railway, Render, VPS, Fly). The SQD Portal stream is a
singleton long-lived process; you must run **a single replica**. Next.js
`instrumentation.ts` boots the stream once on server start; the `globalThis`
guard keeps it alive across dev HMR.

Not compatible with Vercel Edge — uses Node's `http`/`https` and a
long-running connection.

## Notes

- **429 ≠ fraud.** Rate-limit responses are tracked separately and do not
  count as strikes.
- **`eth_getBlockReceipts` coverage varies.** Providers that don't support
  it (e.g. Cloudflare) are marked N/A for receipts and bloom checks.
- **Typed txs & blobs.** Typed-tx envelopes (`type || RLP(payload)`) go into
  the trie as-is. Blob (EIP-4844) transactions go in without the network-form
  sidecar — the trie leaf is the _no-sidecar_ envelope.
- **Finality lag.** The app subscribes to SQD's `finalized-stream` to avoid
  racing the RPCs' head; a 2–3 block lag is normal.
- **Rolling window** is 200 blocks per chain, kept in memory. No database.

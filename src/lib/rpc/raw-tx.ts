import {
  LegacyTransaction,
  AccessListEIP2930Transaction,
  FeeMarketEIP1559Transaction,
  BlobEIP4844Transaction,
  TransactionFactory,
} from "@ethereumjs/tx";
import { Common, Chain, Hardfork } from "@ethereumjs/common";
import { bytesToHex } from "@ethereumjs/util";
import type { HexString } from "../chains";

// A Common tuned to Cancun-ish Mainnet is fine for serialization only —
// we are not executing, just re-encoding bytes for the trie.
const common = new Common({
  chain: Chain.Mainnet,
  hardfork: Hardfork.Cancun,
});

/**
 * Re-serialize a decoded JSON-RPC transaction (as returned by
 * `eth_getBlockByNumber(true)`) into the exact raw bytes that go into the
 * transactions trie leaf.
 *
 *   - Legacy (type 0): RLP([nonce, gasPrice, gasLimit, to, value, data, v, r, s])
 *   - Typed (EIP-2718): <type byte> || RLP([...])
 *
 * This is the fallback path when an RPC does not support
 * eth_getRawTransactionByHash.
 */
export function serializeRpcTx(tx: any): HexString {
  const type = tx.type == null ? 0 : typeof tx.type === "string" ? parseInt(tx.type, 16) : tx.type;

  const common2 = common;

  const base = {
    nonce: BigInt(tx.nonce),
    gasLimit: BigInt(tx.gas),
    to: tx.to ?? undefined,
    value: BigInt(tx.value ?? "0x0"),
    data: tx.input ?? tx.data ?? "0x",
    v: tx.v != null ? BigInt(tx.v) : undefined,
    r: tx.r,
    s: tx.s,
  } as any;

  let instance: any;
  switch (type) {
    case 0:
      instance = LegacyTransaction.fromTxData(
        { ...base, gasPrice: BigInt(tx.gasPrice) },
        { common: common2 },
      );
      break;
    case 1:
      instance = AccessListEIP2930Transaction.fromTxData(
        {
          ...base,
          chainId: BigInt(tx.chainId),
          gasPrice: BigInt(tx.gasPrice),
          accessList: tx.accessList ?? [],
        },
        { common: common2 },
      );
      break;
    case 2:
      instance = FeeMarketEIP1559Transaction.fromTxData(
        {
          ...base,
          chainId: BigInt(tx.chainId),
          maxFeePerGas: BigInt(tx.maxFeePerGas),
          maxPriorityFeePerGas: BigInt(tx.maxPriorityFeePerGas),
          accessList: tx.accessList ?? [],
        },
        { common: common2 },
      );
      break;
    case 3:
      instance = BlobEIP4844Transaction.fromTxData(
        {
          ...base,
          chainId: BigInt(tx.chainId),
          maxFeePerGas: BigInt(tx.maxFeePerGas),
          maxPriorityFeePerGas: BigInt(tx.maxPriorityFeePerGas),
          maxFeePerBlobGas: BigInt(tx.maxFeePerBlobGas ?? 0),
          accessList: tx.accessList ?? [],
          blobVersionedHashes: tx.blobVersionedHashes ?? [],
        },
        { common: common2 },
      );
      break;
    default:
      // Unknown type — let TransactionFactory handle it; may throw on unsupported.
      instance = (TransactionFactory as any).fromTxData({ ...tx }, { common: common2 });
  }

  return bytesToHex(instance.serialize()) as HexString;
}

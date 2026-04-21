export type HexString = `0x${string}`;

export interface ProviderConfig {
  id: string;
  label: string;
  url: string;
  rpsCap: number; // max requests per second against this provider
  supportsGetBlockReceipts: boolean;
}

export interface ChainConfig {
  id: string;
  label: string;
  portalDataset: string; // e.g. "ethereum-mainnet"
  portalUrl: string;
  blockTimeMs: number;
  providers: ProviderConfig[];
  chainIdHex: HexString;
}

const SQD_PORTAL_BASE = "https://portal.sqd.dev/datasets";

export const CHAINS: ChainConfig[] = [
  {
    id: "ethereum",
    label: "Ethereum",
    portalDataset: "ethereum-mainnet",
    portalUrl: `${SQD_PORTAL_BASE}/ethereum-mainnet`,
    blockTimeMs: 12_000,
    chainIdHex: "0x1",
    providers: [
      { id: "publicnode", label: "PublicNode", url: "https://ethereum-rpc.publicnode.com", rpsCap: 5, supportsGetBlockReceipts: true },
      { id: "cloudflare", label: "Cloudflare", url: "https://cloudflare-eth.com", rpsCap: 2, supportsGetBlockReceipts: false },
      { id: "ankr", label: "Ankr", url: "https://rpc.ankr.com/eth", rpsCap: 2, supportsGetBlockReceipts: true },
      { id: "llama", label: "LlamaNodes", url: "https://eth.llamarpc.com", rpsCap: 5, supportsGetBlockReceipts: true },
      { id: "blast", label: "Blast", url: "https://eth-mainnet.public.blastapi.io", rpsCap: 5, supportsGetBlockReceipts: true },
      { id: "1rpc", label: "1RPC", url: "https://1rpc.io/eth", rpsCap: 2, supportsGetBlockReceipts: true },
      { id: "drpc", label: "DRPC", url: "https://eth.drpc.org", rpsCap: 5, supportsGetBlockReceipts: true },
      { id: "flashbots", label: "Flashbots", url: "https://rpc.flashbots.net", rpsCap: 5, supportsGetBlockReceipts: false },
      { id: "blockpi", label: "BlockPI", url: "https://ethereum.blockpi.network/v1/rpc/public", rpsCap: 5, supportsGetBlockReceipts: true },
      { id: "tenderly", label: "Tenderly", url: "https://mainnet.gateway.tenderly.co", rpsCap: 5, supportsGetBlockReceipts: true },
    ],
  },
  {
    id: "base",
    label: "Base",
    portalDataset: "base-mainnet",
    portalUrl: `${SQD_PORTAL_BASE}/base-mainnet`,
    blockTimeMs: 2_000,
    chainIdHex: "0x2105",
    providers: [
      { id: "base-official", label: "base.org", url: "https://mainnet.base.org", rpsCap: 5, supportsGetBlockReceipts: true },
      { id: "publicnode", label: "PublicNode", url: "https://base-rpc.publicnode.com", rpsCap: 5, supportsGetBlockReceipts: true },
      { id: "ankr", label: "Ankr", url: "https://rpc.ankr.com/base", rpsCap: 2, supportsGetBlockReceipts: true },
      { id: "blast", label: "Blast", url: "https://base-mainnet.public.blastapi.io", rpsCap: 5, supportsGetBlockReceipts: true },
      { id: "drpc", label: "DRPC", url: "https://base.drpc.org", rpsCap: 5, supportsGetBlockReceipts: true },
      { id: "llama", label: "LlamaNodes", url: "https://base.llamarpc.com", rpsCap: 5, supportsGetBlockReceipts: true },
    ],
  },
  {
    id: "arbitrum",
    label: "Arbitrum One",
    portalDataset: "arbitrum-one",
    portalUrl: `${SQD_PORTAL_BASE}/arbitrum-one`,
    blockTimeMs: 250,
    chainIdHex: "0xa4b1",
    providers: [
      { id: "arbitrum-official", label: "arbitrum.io", url: "https://arb1.arbitrum.io/rpc", rpsCap: 5, supportsGetBlockReceipts: true },
      { id: "publicnode", label: "PublicNode", url: "https://arbitrum-one-rpc.publicnode.com", rpsCap: 5, supportsGetBlockReceipts: true },
      { id: "ankr", label: "Ankr", url: "https://rpc.ankr.com/arbitrum", rpsCap: 2, supportsGetBlockReceipts: true },
      { id: "blast", label: "Blast", url: "https://arbitrum-one.public.blastapi.io", rpsCap: 5, supportsGetBlockReceipts: true },
      { id: "drpc", label: "DRPC", url: "https://arbitrum.drpc.org", rpsCap: 5, supportsGetBlockReceipts: true },
      { id: "llama", label: "LlamaNodes", url: "https://arbitrum.llamarpc.com", rpsCap: 5, supportsGetBlockReceipts: true },
    ],
  },
  {
    id: "optimism",
    label: "Optimism",
    portalDataset: "optimism-mainnet",
    portalUrl: `${SQD_PORTAL_BASE}/optimism-mainnet`,
    blockTimeMs: 2_000,
    chainIdHex: "0xa",
    providers: [
      { id: "optimism-official", label: "optimism.io", url: "https://mainnet.optimism.io", rpsCap: 5, supportsGetBlockReceipts: true },
      { id: "publicnode", label: "PublicNode", url: "https://optimism-rpc.publicnode.com", rpsCap: 5, supportsGetBlockReceipts: true },
      { id: "ankr", label: "Ankr", url: "https://rpc.ankr.com/optimism", rpsCap: 2, supportsGetBlockReceipts: true },
      { id: "blast", label: "Blast", url: "https://optimism-mainnet.public.blastapi.io", rpsCap: 5, supportsGetBlockReceipts: true },
      { id: "drpc", label: "DRPC", url: "https://optimism.drpc.org", rpsCap: 5, supportsGetBlockReceipts: true },
      { id: "llama", label: "LlamaNodes", url: "https://optimism.llamarpc.com", rpsCap: 5, supportsGetBlockReceipts: true },
    ],
  },
  {
    id: "polygon",
    label: "Polygon",
    portalDataset: "polygon-mainnet",
    portalUrl: `${SQD_PORTAL_BASE}/polygon-mainnet`,
    blockTimeMs: 2_000,
    chainIdHex: "0x89",
    providers: [
      { id: "polygon-official", label: "polygon-rpc.com", url: "https://polygon-rpc.com", rpsCap: 5, supportsGetBlockReceipts: true },
      { id: "publicnode", label: "PublicNode", url: "https://polygon-bor-rpc.publicnode.com", rpsCap: 5, supportsGetBlockReceipts: true },
      { id: "ankr", label: "Ankr", url: "https://rpc.ankr.com/polygon", rpsCap: 2, supportsGetBlockReceipts: true },
      { id: "blast", label: "Blast", url: "https://polygon-mainnet.public.blastapi.io", rpsCap: 5, supportsGetBlockReceipts: true },
      { id: "drpc", label: "DRPC", url: "https://polygon.drpc.org", rpsCap: 5, supportsGetBlockReceipts: true },
      { id: "llama", label: "LlamaNodes", url: "https://polygon.llamarpc.com", rpsCap: 5, supportsGetBlockReceipts: true },
    ],
  },
];

export function getChain(id: string): ChainConfig {
  const c = CHAINS.find((x) => x.id === id);
  if (!c) throw new Error(`unknown chain: ${id}`);
  return c;
}

export const DEFAULT_CHAIN_ID = "ethereum";

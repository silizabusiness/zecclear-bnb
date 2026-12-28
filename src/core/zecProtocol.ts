import {
  keccak256,
  encodePacked,
  encodeAbiParameters,
  parseAbiParameters,
  toHex,
  hexToBytes,
  createPublicClient,
  http,
  isAddress,
} from 'viem';
import { bscTestnet } from 'viem/chains';

export const ZATOSHIS_PER_ZEC = 100_000_000n;
export const MAX_ZCASH_MEMO_BYTES = 512;
export const BSC_TESTNET_RPC = 'https://data-seed-prebsc-1-s1.binance.org:8545';
export const ZECCLEAR_CONTRACT_ADDRESS = '0x10cA8f83168B59E355dc691bBf72bABa97e0ce4e' as const;
export const DEPLOY_TX_HASH = '0x5fa86aa9fb918f1042b6f70fa66307b7c314bd06b14961be5d85bbca574407f8' as const;

export const ZECCLEAR_ABI = [
  {
    type: 'function',
    name: 'totalOrders',
    stateMutability: 'view',
    inputs: [],
    outputs: [{ type: 'uint256' }],
  },
  {
    type: 'function',
    name: 'totalSettledOrders',
    stateMutability: 'view',
    inputs: [],
    outputs: [{ type: 'uint256' }],
  },
  {
    type: 'function',
    name: 'totalSettledVolumeWei',
    stateMutability: 'view',
    inputs: [],
    outputs: [{ type: 'uint256' }],
  },
  {
    type: 'function',
    name: 'orders',
    stateMutability: 'view',
    inputs: [{ name: 'orderId', type: 'bytes32' }],
    outputs: [
      { name: 'maker', type: 'address' },
      { name: 'recipient', type: 'address' },
      { name: 'amount', type: 'uint128' },
      { name: 'maxRelayerFee', type: 'uint128' },
      { name: 'hashlock', type: 'bytes32' },
      { name: 'invoiceCommitment', type: 'bytes32' },
      { name: 'timelock', type: 'uint64' },
      { name: 'settledAt', type: 'uint64' },
      { name: 'status', type: 'uint8' },
      { name: 'zecTxHash', type: 'bytes32' },
      { name: 'receiptRoot', type: 'bytes32' },
    ],
  },
  {
    type: 'function',
    name: 'createOrder',
    stateMutability: 'payable',
    inputs: [
      { name: 'orderId', type: 'bytes32' },
      { name: 'recipient', type: 'address' },
      { name: 'hashlock', type: 'bytes32' },
      { name: 'invoiceCommitment', type: 'bytes32' },
      { name: 'timelock', type: 'uint64' },
      { name: 'maxRelayerFee', type: 'uint128' },
    ],
    outputs: [],
  },
  {
    type: 'function',
    name: 'claimPayment',
    stateMutability: 'nonpayable',
    inputs: [
      { name: 'orderId', type: 'bytes32' },
      { name: 'preimage', type: 'bytes32' },
      { name: 'zecTxHash', type: 'bytes32' },
      { name: 'receiptRoot', type: 'bytes32' },
      { name: 'relayerFee', type: 'uint256' },
    ],
    outputs: [],
  },
  {
    type: 'function',
    name: 'verifyReceiptLeaf',
    stateMutability: 'view',
    inputs: [
      { name: 'orderId', type: 'bytes32' },
      { name: 'leaf', type: 'bytes32' },
      { name: 'proof', type: 'bytes32[]' },
    ],
    outputs: [{ type: 'bool' }],
  },
] as const;

export type ZcashAddressKind =
  | 'unified_mainnet'
  | 'sapling_mainnet'
  | 'unified_testnet'
  | 'sapling_testnet'
  | 'transparent'
  | 'invalid';

export interface ZcashAddressInfo {
  valid: boolean;
  shielded: boolean;
  network: 'mainnet' | 'testnet' | 'unknown';
  kind: ZcashAddressKind;
  warning?: string;
}

/**
 * Classify a Zcash address and enforce shielded pool hygiene.
 */
export function classifyZcashAddress(addr: string): ZcashAddressInfo {
  const s = addr.trim();
  if (/^u1[0-9a-z]{60,260}$/.test(s)) {
    return { valid: true, shielded: true, network: 'mainnet', kind: 'unified_mainnet' };
  }
  if (/^zs1[0-9a-z]{70,90}$/.test(s)) {
    return { valid: true, shielded: true, network: 'mainnet', kind: 'sapling_mainnet' };
  }
  if (/^utest1[0-9a-z]{60,260}$/.test(s)) {
    return { valid: true, shielded: true, network: 'testnet', kind: 'unified_testnet' };
  }
  if (/^ztestsapling1[0-9a-z]{70,90}$/.test(s)) {
    return { valid: true, shielded: true, network: 'testnet', kind: 'sapling_testnet' };
  }
  if (/^(t1|t3|tm)[1-9A-HJ-NP-Za-km-z]{33}$/.test(s)) {
    return {
      valid: true,
      shielded: false,
      network: s.startsWith('tm') ? 'testnet' : 'mainnet',
      kind: 'transparent',
      warning: 'Transparent ZEC address exposes UTXO graph on-chain. Use a Unified (u1) or Sapling (zs1) shielded address.',
    };
  }
  return { valid: false, shielded: false, network: 'unknown', kind: 'invalid', warning: 'Unrecognized Zcash address format.' };
}

/**
 * Convert decimal ZEC string to exact BigInt zatoshis (zero IEEE-754 float drift).
 */
export function zecToZatoshis(decimalStr: string): bigint {
  const trimmed = decimalStr.trim();
  if (!/^\d+(\.\d{1,8})?$/.test(trimmed)) {
    throw new Error(`Invalid ZEC amount "${decimalStr}": expected non-negative decimal with at most 8 fractional digits`);
  }
  const [whole, frac = ''] = trimmed.split('.');
  const paddedFrac = frac.padEnd(8, '0');
  const zats = BigInt(whole) * ZATOSHIS_PER_ZEC + BigInt(paddedFrac);
  if (zats > 21_000_000n * ZATOSHIS_PER_ZEC) {
    throw new Error('Amount exceeds Zcash 21,000,000 ZEC supply cap');
  }
  return zats;
}

/**
 * Convert BigInt zatoshis to canonical decimal ZEC string.
 */
export function zatoshisToZec(zats: bigint): string {
  if (zats < 0n) throw new Error('Zatoshis cannot be negative');
  const whole = zats / ZATOSHIS_PER_ZEC;
  const frac = (zats % ZATOSHIS_PER_ZEC).toString().padStart(8, '0').replace(/0+$/, '');
  return frac.length > 0 ? `${whole}.${frac}` : whole.toString();
}

function toBase64Url(str: string): string {
  const bytes = new TextEncoder().encode(str);
  if (bytes.length > MAX_ZCASH_MEMO_BYTES) {
    throw new Error(`Zcash memo exceeds 512-byte UTF-8 limit (${bytes.length} bytes)`);
  }
  let bin = '';
  for (const b of bytes) bin += String.fromCharCode(b);
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function fromBase64Url(b64u: string): string {
  const pad = b64u.length % 4 === 0 ? '' : '='.repeat(4 - (b64u.length % 4));
  const b64 = b64u.replace(/-/g, '+').replace(/_/g, '/') + pad;
  const bin = atob(b64);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return new TextDecoder().decode(bytes);
}

/**
 * Build a ZIP-321 compliant Zcash payment URI with base64url shielded memo.
 */
export function buildZip321Uri(params: {
  address: string;
  amountZec: string;
  memo?: string;
  label?: string;
  message?: string;
}): string {
  const info = classifyZcashAddress(params.address);
  if (!info.valid) throw new Error(`Invalid Zcash address: ${params.address}`);
  const zats = zecToZatoshis(params.amountZec);
  if (zats <= 0n) throw new Error('ZIP-321 amount must be greater than zero');

  const query: string[] = [`amount=${zatoshisToZec(zats)}`];
  if (params.memo && params.memo.length > 0) {
    if (!info.shielded) {
      throw new Error('ZIP-321 memos are only valid for shielded (Unified / Sapling) Zcash addresses');
    }
    query.push(`memo=${toBase64Url(params.memo)}`);
  }
  if (params.label) query.push(`label=${encodeURIComponent(params.label)}`);
  if (params.message) query.push(`message=${encodeURIComponent(params.message)}`);
  return `zcash:${params.address.trim()}?${query.join('&')}`;
}

export function parseZip321Uri(uri: string): {
  address: string;
  amountZec: string;
  zatoshis: bigint;
  memo?: string;
  label?: string;
} {
  if (!uri.startsWith('zcash:')) throw new Error('Not a ZIP-321 zcash: URI');
  const [addrPart, queryPart = ''] = uri.slice(6).split('?');
  const params = new URLSearchParams(queryPart);
  const amount = params.get('amount') || '0';
  const memoB64 = params.get('memo');
  return {
    address: addrPart,
    amountZec: amount,
    zatoshis: zecToZatoshis(amount),
    memo: memoB64 ? fromBase64Url(memoB64) : undefined,
    label: params.get('label') || undefined,
  };
}

/**
 * Cryptographic SHA-256 HTLC helpers (EVM precompile 0x02 === Zcash OP_SHA256).
 */
export function generatePreimage(): `0x${string}` {
  const bytes = new Uint8Array(32);
  crypto.getRandomValues(bytes);
  return toHex(bytes);
}

export async function computeSha256Hashlock(preimageHex: `0x${string}`): Promise<`0x${string}`> {
  const bytes = hexToBytes(preimageHex);
  if (bytes.length !== 32) throw new Error('Preimage must be exactly 32 bytes');
  const digest = await crypto.subtle.digest('SHA-256', bytes as unknown as BufferSource);
  return toHex(new Uint8Array(digest));
}

export async function verifyPreimage(preimageHex: `0x${string}`, hashlockHex: `0x${string}`): Promise<boolean> {
  const computed = await computeSha256Hashlock(preimageHex);
  return computed.toLowerCase() === hashlockHex.toLowerCase();
}

/**
 * Compute confidential invoice commitment (hides plaintext invoiceId, ZEC amount, memo on-chain).
 */
export function computeInvoiceCommitment(input: {
  invoiceId: string;
  zecAmountZatoshis: bigint;
  memo: string;
  salt: `0x${string}`;
}): `0x${string}` {
  return keccak256(
    encodeAbiParameters(
      parseAbiParameters('string, uint64, string, bytes32'),
      [input.invoiceId, input.zecAmountZatoshis, input.memo, input.salt]
    )
  );
}

export function computeOrderId(
  hashlock: `0x${string}`,
  recipient: `0x${string}`,
  amountWei: bigint
): `0x${string}` {
  return keccak256(encodePacked(['bytes32', 'address', 'uint256'], [hashlock, recipient, amountWei]));
}

/**
 * Sorted-Pair Keccak256 Merkle Tree for Selective-Disclosure Payment Receipts
 * (100% byte-identical to ZecClearEscrow.verifyReceiptLeaf on BNB Smart Chain).
 */
export interface ReceiptField {
  key: string;
  value: string;
}

export interface SelectiveReceipt {
  fields: ReceiptField[];
  leaves: `0x${string}`[];
  root: `0x${string}`;
  layers: `0x${string}`[][];
}

export function hashReceiptLeaf(key: string, value: string): `0x${string}` {
  return keccak256(encodeAbiParameters(parseAbiParameters('string, string'), [key, value]));
}

function hashSortedPair(a: `0x${string}`, b: `0x${string}`): `0x${string}` {
  return BigInt(a) <= BigInt(b)
    ? keccak256(encodePacked(['bytes32', 'bytes32'], [a, b]))
    : keccak256(encodePacked(['bytes32', 'bytes32'], [b, a]));
}

export function buildSelectiveDisclosureReceipt(fields: ReceiptField[]): SelectiveReceipt {
  if (fields.length === 0) throw new Error('Receipt must contain at least one field');
  const leaves = fields.map((f) => hashReceiptLeaf(f.key, f.value));
  const layers: `0x${string}`[][] = [leaves];
  while (layers[layers.length - 1].length > 1) {
    const cur = layers[layers.length - 1];
    const next: `0x${string}`[] = [];
    for (let i = 0; i < cur.length; i += 2) {
      const left = cur[i];
      const right = i + 1 < cur.length ? cur[i + 1] : cur[i];
      next.push(hashSortedPair(left, right));
    }
    layers.push(next);
  }
  return {
    fields,
    leaves,
    root: layers[layers.length - 1][0],
    layers,
  };
}

export function getReceiptProof(receipt: SelectiveReceipt, fieldIndex: number): `0x${string}`[] {
  const proof: `0x${string}`[] = [];
  let idx = fieldIndex;
  for (let l = 0; l < receipt.layers.length - 1; l++) {
    const layer = receipt.layers[l];
    const pairIdx = idx % 2 === 0 ? idx + 1 : idx - 1;
    proof.push(pairIdx < layer.length ? layer[pairIdx] : layer[idx]);
    idx = Math.floor(idx / 2);
  }
  return proof;
}

export function verifyReceiptLeafLocal(
  root: `0x${string}`,
  key: string,
  value: string,
  proof: `0x${string}`[]
): boolean {
  let computed = hashReceiptLeaf(key, value);
  for (const sibling of proof) {
    computed = hashSortedPair(computed, sibling);
  }
  return computed.toLowerCase() === root.toLowerCase();
}

export interface DisclosedFieldProof {
  key: string;
  value: string;
  leaf: `0x${string}`;
  proof: `0x${string}`[];
}

export interface PortableSelectiveProof {
  protocol: 'ZecClear-SD-v1';
  chainId: 97;
  contractAddress: `0x${string}`;
  orderId: `0x${string}`;
  receiptRoot: `0x${string}`;
  disclosed: DisclosedFieldProof[];
  redactedKeys: string[];
}

export function exportSelectiveDisclosureBundle(params: {
  orderId: `0x${string}`;
  receipt: SelectiveReceipt;
  revealKeys: string[];
  contractAddress?: `0x${string}`;
}): PortableSelectiveProof {
  const revealSet = new Set(params.revealKeys);
  const disclosed: DisclosedFieldProof[] = [];
  const redactedKeys: string[] = [];

  params.receipt.fields.forEach((f, idx) => {
    if (revealSet.has(f.key)) {
      disclosed.push({
        key: f.key,
        value: f.value,
        leaf: params.receipt.leaves[idx],
        proof: getReceiptProof(params.receipt, idx),
      });
    } else {
      redactedKeys.push(f.key);
    }
  });

  return {
    protocol: 'ZecClear-SD-v1',
    chainId: 97,
    contractAddress: params.contractAddress ?? ZECCLEAR_CONTRACT_ADDRESS,
    orderId: params.orderId,
    receiptRoot: params.receipt.root,
    disclosed,
    redactedKeys,
  };
}

export function verifySelectiveDisclosureBundle(bundle: PortableSelectiveProof): {
  valid: boolean;
  checked: number;
  failedKeys: string[];
} {
  const failedKeys: string[] = [];
  for (const item of bundle.disclosed) {
    const ok = verifyReceiptLeafLocal(bundle.receiptRoot, item.key, item.value, item.proof);
    if (!ok) failedKeys.push(item.key);
  }
  return {
    valid: failedKeys.length === 0 && bundle.disclosed.length > 0,
    checked: bundle.disclosed.length,
    failedKeys,
  };
}

/**
 * Live BNB Smart Chain Testnet RPC helpers.
 */
export function createBscTestnetClient(rpcUrl = BSC_TESTNET_RPC) {
  return createPublicClient({ chain: bscTestnet, transport: http(rpcUrl) });
}

export async function inspectBscWallet(address: string, rpcUrl = BSC_TESTNET_RPC) {
  if (!isAddress(address)) throw new Error(`Invalid BNB Smart Chain address: ${address}`);
  const client = createBscTestnetClient(rpcUrl);
  const [blockNumber, balanceWei, nonce] = await Promise.all([
    client.getBlockNumber(),
    client.getBalance({ address }),
    client.getTransactionCount({ address }),
  ]);
  return {
    address,
    blockNumber,
    balanceWei,
    balanceBnb: (Number(balanceWei) / 1e18).toFixed(6),
    nonce,
    isFreshZeroNonce: nonce === 0 && balanceWei === 0n,
  };
}

export async function readEscrowContractState(
  contractAddress: `0x${string}` = ZECCLEAR_CONTRACT_ADDRESS,
  rpcUrl = BSC_TESTNET_RPC
) {
  const client = createBscTestnetClient(rpcUrl);
  const [bytecode, totalOrders, totalSettledOrders, totalSettledVolumeWei] = await Promise.all([
    client.getCode({ address: contractAddress }),
    client.readContract({ address: contractAddress, abi: ZECCLEAR_ABI, functionName: 'totalOrders' }),
    client.readContract({ address: contractAddress, abi: ZECCLEAR_ABI, functionName: 'totalSettledOrders' }),
    client.readContract({ address: contractAddress, abi: ZECCLEAR_ABI, functionName: 'totalSettledVolumeWei' }),
  ]);
  return {
    contractAddress,
    deployed: Boolean(bytecode && bytecode.length > 2),
    bytecodeBytes: bytecode ? (bytecode.length - 2) / 2 : 0,
    totalOrders,
    totalSettledOrders,
    totalSettledVolumeWei,
  };
}

import {
  getNoirWallet,
  type FundingSource,
  type ZcashConnectResult,
  type ZcashBalanceResult,
} from '@noir-wallet/sdk';

export interface ZecWalletSession {
  mode: 'noir-extension' | 'sandbox';
  connected: boolean;
  shieldedAddress: string;
  transparentAddress: string;
  bonsaiAddress?: string;
  synced: boolean;
  balances: {
    shielded: string;
    transparent: string;
    bonsai?: string;
    available?: string;
  };
  extensionVersion?: string;
}

const SANDBOX_SHIELDED =
  'u1zecclear9q8m3v4r7x2k6n5p8w0y4z9c3d7f2h6j8l0m4n2p6q8r0s2t4u6v8w0x2y4z6a8c0d2e4f6g8h0j2k4l6m8n0p2q4r6s8t0u2v4w6x8y0z2';
const SANDBOX_TRANSPARENT = 't1ZecC1earSandbox8x9m4n2p6q8r9s2t4u';

export function detectNoirWalletExtension(): { installed: boolean; version?: string; hasEvm: boolean } {
  try {
    const wallet = getNoirWallet();
    if (!wallet) return { installed: false, hasEvm: false };
    return {
      installed: true,
      version: wallet.version,
      hasEvm: Boolean(wallet.ethereum),
    };
  } catch {
    return { installed: false, hasEvm: false };
  }
}

export async function checkSilentNoirConnection(): Promise<ZecWalletSession | null> {
  const wallet = getNoirWallet();
  if (!wallet) return null;
  const conn: ZcashConnectResult | null = await wallet.zcash.getAccounts();
  if (!conn) return null;
  const bal: ZcashBalanceResult = await wallet.zcash.getBalance();
  const primaryBal = bal.accounts?.[0];
  return {
    mode: 'noir-extension',
    connected: true,
    shieldedAddress: conn.shielded,
    transparentAddress: conn.transparent,
    bonsaiAddress: conn.bonsai,
    synced: primaryBal ? primaryBal.synced : true,
    balances: {
      shielded: bal.shielded,
      transparent: bal.transparent,
      bonsai: bal.bonsai,
      available: bal.available,
    },
    extensionVersion: wallet.version,
  };
}

export async function connectNoirOrSandbox(forceSandbox = false): Promise<ZecWalletSession> {
  const wallet = forceSandbox ? null : getNoirWallet();
  if (!wallet) {
    return {
      mode: 'sandbox',
      connected: true,
      shieldedAddress: SANDBOX_SHIELDED,
      transparentAddress: SANDBOX_TRANSPARENT,
      synced: true,
      balances: {
        shielded: '14.85000000',
        transparent: '0.00000000',
        available: '14.85000000',
      },
      extensionVersion: 'sandbox-v2.2.1-parity',
    };
  }

  const conn = await wallet.zcash.connect();
  const bal = await wallet.zcash.getBalance();
  const primaryBal = bal.accounts?.[0];
  return {
    mode: 'noir-extension',
    connected: true,
    shieldedAddress: conn.shielded,
    transparentAddress: conn.transparent,
    bonsaiAddress: conn.bonsai,
    synced: primaryBal ? primaryBal.synced : true,
    balances: {
      shielded: bal.shielded,
      transparent: bal.transparent,
      bonsai: bal.bonsai,
      available: bal.available,
    },
    extensionVersion: wallet.version,
  };
}

/**
 * Send a shielded ZEC payment via @noir-wallet/sdk@2.2.1 (strictly defaults to fundingSource: 'shielded').
 */
export async function sendShieldedZecPayment(params: {
  session: ZecWalletSession;
  to: string;
  amount: string;
  memo: string;
  fundingSource?: FundingSource;
}): Promise<{ txid: string; mode: 'noir-extension' | 'sandbox'; fundingSource: FundingSource }> {
  const fundingSource: FundingSource = params.fundingSource ?? 'shielded';

  if (params.session.mode === 'noir-extension') {
    const wallet = getNoirWallet();
    if (!wallet) throw new Error('Noir Wallet extension disconnected');
    const txid: string = await wallet.zcash.sendTransaction({
      to: params.to,
      amount: params.amount,
      memo: fundingSource === 'bonsai' ? undefined : params.memo,
      fundingSource,
    });
    return {
      txid,
      mode: 'noir-extension',
      fundingSource,
    };
  }

  // Deterministic sandbox receipt (clearly labeled as Sandbox mode)
  const payload = new TextEncoder().encode(`${params.to}:${params.amount}:${params.memo}:${Date.now()}`);
  const digest = await crypto.subtle.digest('SHA-256', payload);
  const txid = Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
  return {
    txid,
    mode: 'sandbox',
    fundingSource,
  };
}

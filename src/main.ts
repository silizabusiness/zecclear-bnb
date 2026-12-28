import './styles.css';
import QRCode from 'qrcode';
import {
  ZECCLEAR_CONTRACT_ADDRESS,
  DEPLOY_TX_HASH,
  BSC_TESTNET_RPC,
  classifyZcashAddress,
  zecToZatoshis,
  buildZip321Uri,
  generatePreimage,
  computeSha256Hashlock,
  verifyPreimage,
  computeInvoiceCommitment,
  computeOrderId,
  buildSelectiveDisclosureReceipt,
  exportSelectiveDisclosureBundle,
  verifySelectiveDisclosureBundle,
  inspectBscWallet,
  readEscrowContractState,
  type SelectiveReceipt,
  type PortableSelectiveProof,
} from './core/zecProtocol';
import {
  detectNoirWalletExtension,
  checkSilentNoirConnection,
  connectNoirOrSandbox,
  sendShieldedZecPayment,
  type ZecWalletSession,
} from './core/noirWalletClient';
import { toHex } from 'viem';

type TabKey = 'invoice' | 'settlement' | 'disclosure' | 'privacy';

interface GeneratedOrder {
  invoiceId: string;
  zecAmount: string;
  zatoshis: bigint;
  bnbRecipient: `0x${string}`;
  bnbAmountWei: bigint;
  maxRelayerFeeWei: bigint;
  memo: string;
  salt: `0x${string}`;
  preimage: `0x${string}`;
  hashlock: `0x${string}`;
  invoiceCommitment: `0x${string}`;
  orderId: `0x${string}`;
  zip321Uri: string;
  zecTxid?: string;
  receipt: SelectiveReceipt;
}

const state: {
  tab: TabKey;
  session: ZecWalletSession | null;
  noirInstalled: boolean;
  noirVersion?: string;
  bscContract: {
    loading: boolean;
    deployed: boolean;
    bytecodeBytes: number;
    totalOrders: string;
    totalSettledOrders: string;
    error?: string;
  };
  walletInspect: {
    loading: boolean;
    address: string;
    balanceBnb?: string;
    nonce?: number;
    isFreshZeroNonce?: boolean;
    blockNumber?: string;
    error?: string;
  };
  order: GeneratedOrder | null;
  revealKeys: Set<string>;
  exportedBundle: PortableSelectiveProof | null;
  verifyResult: string | null;
  statusBanner: string;
} = {
  tab: 'invoice',
  session: null,
  noirInstalled: false,
  bscContract: {
    loading: true,
    deployed: false,
    bytecodeBytes: 0,
    totalOrders: '—',
    totalSettledOrders: '—',
  },
  walletInspect: {
    loading: false,
    address: '0x000000000000000000000000000000000000dEaD',
  },
  order: null,
  revealKeys: new Set(['invoiceId', 'zecAmountZatoshis', 'fundingSource', 'zecTxHash']),
  exportedBundle: null,
  verifyResult: null,
  statusBanner: '',
};

const LOGO_SVG = `
<svg width="38" height="38" viewBox="0 0 40 40" fill="none" xmlns="http://www.w3.org/2000/svg" aria-label="ZecClear Logo">
  <rect width="40" height="40" rx="10" fill="#101218" stroke="#32384B" stroke-width="1.2"/>
  <path d="M20 6L32 13V27L20 34L8 27V13L20 6Z" stroke="#F4B728" stroke-width="1.8" fill="rgba(244,183,40,0.08)"/>
  <path d="M14 15H26L14 25H26" stroke="#F3F4F6" stroke-width="2.2" stroke-linecap="square" stroke-linejoin="miter"/>
  <circle cx="29" cy="11" r="2.5" fill="#10B981"/>
</svg>
`;

function esc(s: string): string {
  return s
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

async function refreshBscContract() {
  state.bscContract.loading = true;
  render();
  try {
    const info = await readEscrowContractState(ZECCLEAR_CONTRACT_ADDRESS, BSC_TESTNET_RPC);
    state.bscContract = {
      loading: false,
      deployed: info.deployed,
      bytecodeBytes: info.bytecodeBytes,
      totalOrders: info.totalOrders.toString(),
      totalSettledOrders: info.totalSettledOrders.toString(),
    };
  } catch (err) {
    state.bscContract = {
      loading: false,
      deployed: false,
      bytecodeBytes: 0,
      totalOrders: '—',
      totalSettledOrders: '—',
      error: err instanceof Error ? err.message : String(err),
    };
  }
  render();
}

async function handleInspectRecipient(address: string) {
  state.walletInspect = { loading: true, address };
  render();
  try {
    const info = await inspectBscWallet(address, BSC_TESTNET_RPC);
    state.walletInspect = {
      loading: false,
      address: info.address,
      balanceBnb: info.balanceBnb,
      nonce: info.nonce,
      isFreshZeroNonce: info.isFreshZeroNonce,
      blockNumber: info.blockNumber.toString(),
    };
  } catch (err) {
    state.walletInspect = {
      loading: false,
      address,
      error: err instanceof Error ? err.message : String(err),
    };
  }
  render();
}

async function handleCreateInvoice(form: {
  invoiceId: string;
  zecAmount: string;
  bnbRecipient: string;
  bnbAmount: string;
  memo: string;
}) {
  if (!state.session) {
    state.session = await connectNoirOrSandbox(false);
  }
  const zatoshis = zecToZatoshis(form.zecAmount);
  const bnbRecipient = form.bnbRecipient.trim() as `0x${string}`;
  if (!/^0x[0-9a-fA-F]{40}$/.test(bnbRecipient)) {
    throw new Error('Enter a valid 0x BNB Smart Chain recipient address.');
  }
  const bnbFloat = Number(form.bnbAmount);
  if (!Number.isFinite(bnbFloat) || bnbFloat <= 0) {
    throw new Error('Enter a positive BNB payout amount.');
  }
  const bnbAmountWei = BigInt(Math.round(bnbFloat * 1e9)) * 1_000_000_000n;
  const maxRelayerFeeWei = bnbAmountWei / 50n; // 2% cap

  const preimage = generatePreimage();
  const hashlock = await computeSha256Hashlock(preimage);
  const saltBytes = new Uint8Array(32);
  crypto.getRandomValues(saltBytes);
  const salt = toHex(saltBytes);

  const invoiceCommitment = computeInvoiceCommitment({
    invoiceId: form.invoiceId,
    zecAmountZatoshis: zatoshis,
    memo: form.memo,
    salt,
  });

  const orderId = computeOrderId(hashlock, bnbRecipient, bnbAmountWei);

  // Encode compact HTLC ref in ZIP-321 shielded memo (strictly <= 512 bytes)
  const zipMemo = `ZecClear|${form.invoiceId}|H:${hashlock.slice(0, 18)}|${form.memo}`.slice(0, 480);
  const zip321Uri = buildZip321Uri({
    address: state.session.shieldedAddress,
    amountZec: form.zecAmount,
    memo: zipMemo,
    label: `ZecClear ${form.invoiceId}`,
  });

  const receipt = buildSelectiveDisclosureReceipt([
    { key: 'invoiceId', value: form.invoiceId },
    { key: 'zecAmountZatoshis', value: zatoshis.toString() },
    { key: 'bnbAmountWei', value: bnbAmountWei.toString() },
    { key: 'recipient', value: bnbRecipient.toLowerCase() },
    { key: 'zecTxHash', value: 'pending-shielded-send' },
    { key: 'fundingSource', value: 'shielded' },
    { key: 'memo', value: form.memo },
    { key: 'salt', value: salt },
  ]);

  state.order = {
    invoiceId: form.invoiceId,
    zecAmount: form.zecAmount,
    zatoshis,
    bnbRecipient,
    bnbAmountWei,
    maxRelayerFeeWei,
    memo: form.memo,
    salt,
    preimage,
    hashlock,
    invoiceCommitment,
    orderId,
    zip321Uri,
    receipt,
  };

  state.exportedBundle = exportSelectiveDisclosureBundle({
    orderId,
    receipt,
    revealKeys: [...state.revealKeys],
  });
  state.statusBanner = `Generated SHA-256 HTLC Order ${orderId.slice(0, 14)}… + ZIP-321 Shielded Invoice.`;
  render();
  await drawQrIfPresent();
}

async function drawQrIfPresent() {
  const canvas = document.getElementById('zip321-qr') as HTMLCanvasElement | null;
  if (canvas && state.order) {
    await QRCode.toCanvas(canvas, state.order.zip321Uri, {
      width: 210,
      margin: 1,
      color: { dark: '#08090c', light: '#ffffff' },
    });
  }
}

function renderInvoiceTab(): string {
  const addrInfo = state.session ? classifyZcashAddress(state.session.shieldedAddress) : null;
  return `
    <div class="grid-2">
      <div>
        <h3 style="margin-top:0">1. Noir Wallet (@noir-wallet/sdk v2.2.1)</h3>
        <p style="color:var(--muted);font-size:0.86rem;margin-top:0">
          Connects directly to Noir Wallet's shielded Zcash pool (<code>fundingSource: 'shielded'</code>) with Quantum-Safe Bonsai awareness, or runs in deterministic Sandbox mode for extension-free review.
        </p>
        <div class="btn-row" style="margin-bottom:16px">
          <button class="btn primary" id="btn-connect-noir">
            ${state.noirInstalled ? 'Connect Noir Wallet Extension' : 'Connect Noir Wallet (Auto-Fallback Sandbox)'}
          </button>
          <button class="btn" id="btn-connect-sandbox">Launch Sandbox Session</button>
        </div>
        ${
          state.session
            ? `<div class="code-box" style="margin-bottom:18px">Mode: ${state.session.mode === 'noir-extension' ? 'LIVE NOIR WALLET EXTENSION' : 'SANDBOX PARITY MODE (v2.2.1)'}
Shielded Address: ${esc(state.session.shieldedAddress)}
Pool Classification: ${addrInfo?.kind ?? 'unknown'} (shielded: ${addrInfo?.shielded})
Shielded Balance: ${esc(state.session.balances.shielded)} ZEC | Synced: ${state.session.synced}</div>`
            : ''
        }

        <h3>2. Create Shielded ZEC → BNB Payment Invoice</h3>
        <div class="field">
          <label><span>Invoice Reference (hidden on-chain via commitment)</span></label>
          <input type="text" id="in-invoice-id" value="${esc(state.order?.invoiceId ?? 'INV-2026-042')}" />
        </div>
        <div class="grid-2" style="gap:12px">
          <div class="field">
            <label><span>Shielded ZEC Amount</span><span>Exact BigInt zatoshis</span></label>
            <input type="text" id="in-zec-amount" value="${esc(state.order?.zecAmount ?? '0.25')}" />
          </div>
          <div class="field">
            <label><span>BNB Settlement Payout</span><span>tBNB on Chain 97</span></label>
            <input type="text" id="in-bnb-amount" value="0.025" />
          </div>
        </div>
        <div class="field">
          <label><span>Recipient BNB Smart Chain Address</span><a href="#" id="link-inspect-bsc">Inspect on BSC Testnet RPC</a></label>
          <input type="text" id="in-bnb-recipient" value="${esc(state.walletInspect.address)}" />
        </div>
        ${
          state.walletInspect.balanceBnb !== undefined
            ? `<div style="margin-bottom:12px"><span class="status-pill ${state.walletInspect.isFreshZeroNonce ? 'ok' : 'warn'}">
                BSC Block #${state.walletInspect.blockNumber} · Balance: ${state.walletInspect.balanceBnb} tBNB · Nonce: ${state.walletInspect.nonce}
                ${state.walletInspect.isFreshZeroNonce ? ' · Fresh 0-Nonce Wallet' : ''}
              </span></div>`
            : state.walletInspect.error
            ? `<div style="margin-bottom:12px"><span class="status-pill err">${esc(state.walletInspect.error)}</span></div>`
            : ''
        }
        <div class="field">
          <label><span>Encrypted Zcash Shielded Memo (UTF-8 ≤ 512 bytes)</span></label>
          <input type="text" id="in-memo" value="${esc(state.order?.memo ?? 'Q4 Contractor Milestone #4 — Shielded Settlement')}" />
        </div>
        <div class="btn-row">
          <button class="btn primary" id="btn-generate-order">Generate SHA-256 HTLC + ZIP-321 Invoice</button>
        </div>
      </div>

      <div>
        <h3 style="margin-top:0">3. Cryptographic Artifact &amp; ZIP-321 QR</h3>
        ${
          state.order
            ? `
              <div class="qr-wrap" style="margin-bottom:16px">
                <canvas id="zip321-qr"></canvas>
                <div style="font-size:0.78rem;color:var(--muted);text-align:center">
                  Scan with NoirWallet, Zashi, or YWallet (ZIP-321 Shielded URI)
                </div>
                <div class="btn-row" style="margin-top:4px">
                  <button class="btn emerald" id="btn-send-noir">Pay via NoirWallet SDK (shielded)</button>
                </div>
              </div>
              <div class="code-box">orderId:           ${state.order.orderId}
hashlock (SHA256): ${state.order.hashlock}
preimage (secret): ${state.order.preimage}
invoiceCommitment: ${state.order.invoiceCommitment}
receiptRoot:       ${state.order.receipt.root}
zatoshis (BigInt): ${state.order.zatoshis.toString()}
${state.order.zecTxid ? `shieldedZecTxid:   ${state.order.zecTxid}` : 'shieldedZecTxid:   (awaiting shielded send)'}</div>
            `
            : `<div class="code-box" style="color:var(--muted)">Click "Generate SHA-256 HTLC + ZIP-321 Invoice" to lock a fresh 32-byte preimage, confidential invoice commitment, Merkle receipt root, and scannable ZIP-321 shielded QR code.</div>`
        }
      </div>
    </div>
  `;
}

function renderSettlementTab(): string {
  return `
    <div class="grid-2">
      <div>
        <h3 style="margin-top:0">Live BSC Testnet Contract (Chain ID 97)</h3>
        <p style="color:var(--muted);font-size:0.86rem;margin-top:0">
          <code>ZecClearEscrow.sol</code> is deployed on BNB Smart Chain Testnet and verified with Sourcify <strong>exact_match</strong> (creation + runtime bytecode).
        </p>
        <div class="code-box" style="margin-bottom:14px">Contract:   ${ZECCLEAR_CONTRACT_ADDRESS}
Deploy TX:  ${DEPLOY_TX_HASH}
Sourcify:   exact_match (Match ID #63974586)
Bytecode:   ${state.bscContract.loading ? 'Querying RPC…' : `${state.bscContract.bytecodeBytes} bytes (live)`}
Orders:     ${state.bscContract.totalOrders} total / ${state.bscContract.totalSettledOrders} settled</div>
        <div class="btn-row">
          <a class="btn primary" target="_blank" rel="noopener" href="https://testnet.bscscan.com/address/${ZECCLEAR_CONTRACT_ADDRESS}">View on BscScan Testnet</a>
          <a class="btn" target="_blank" rel="noopener" href="https://repo.sourcify.dev/97/${ZECCLEAR_CONTRACT_ADDRESS}/">Sourcify Exact Match</a>
          <button class="btn" id="btn-refresh-bsc">Refresh Live RPC</button>
        </div>
      </div>

      <div>
        <h3 style="margin-top:0">SHA-256 HTLC Preimage Verifier (EVM 0x02 Parity)</h3>
        <p style="color:var(--muted);font-size:0.86rem;margin-top:0">
          Verify locally that <code>sha256(abi.encodePacked(preimage)) === hashlock</code> before calling <code>ZecClearEscrow.claimPayment()</code> (gasless relayer compatible for 0-nonce fresh wallets).
        </p>
        <div class="field">
          <label><span>32-Byte Preimage (0x…)</span></label>
          <input type="text" id="ver-preimage" value="${state.order?.preimage ?? ''}" placeholder="0x…" />
        </div>
        <div class="field">
          <label><span>Expected SHA-256 Hashlock (0x…)</span></label>
          <input type="text" id="ver-hashlock" value="${state.order?.hashlock ?? ''}" placeholder="0x…" />
        </div>
        <div class="btn-row">
          <button class="btn emerald" id="btn-verify-preimage">Verify SHA-256 Parity</button>
        </div>
        <div id="preimage-ver-out" style="margin-top:12px"></div>
      </div>
    </div>
  `;
}

function renderDisclosureTab(): string {
  if (!state.order) {
    return `<div class="code-box" style="color:var(--muted)">Generate an invoice in Tab 1 first to construct a Merkle Selective-Disclosure Receipt.</div>`;
  }
  const fields = state.order.receipt.fields;
  const bundleJson = state.exportedBundle ? JSON.stringify(state.exportedBundle, null, 2) : '';

  return `
    <div class="grid-2">
      <div>
        <h3 style="margin-top:0">Select Fields to Disclose to Auditor / Merchant</h3>
        <p style="color:var(--muted);font-size:0.85rem;margin-top:0">
          Unchecked fields remain cryptographically redacted while checked fields receive sorted-pair Keccak256 Merkle proofs matching <code>ZecClearEscrow.verifyReceiptLeaf()</code> on BNB Smart Chain.
        </p>
        <div class="check-list">
          ${fields
            .map(
              (f) => `
            <label class="check-item">
              <input type="checkbox" class="sd-toggle" data-key="${esc(f.key)}" ${state.revealKeys.has(f.key) ? 'checked' : ''} />
              <span><strong>${esc(f.key)}</strong></span>
            </label>`
            )
            .join('')}
        </div>
        <div class="btn-row">
          <button class="btn primary" id="btn-verify-bundle">Run Independent Merkle Proof Verification</button>
        </div>
        ${state.verifyResult ? `<div style="margin-top:12px"><span class="status-pill ok">${esc(state.verifyResult)}</span></div>` : ''}
      </div>

      <div>
        <h3 style="margin-top:0">Portable Selective-Disclosure Proof (ZecClear-SD-v1)</h3>
        <div class="code-box" style="max-height:360px;overflow:auto">${esc(bundleJson)}</div>
      </div>
    </div>
  `;
}

function renderPrivacyTab(): string {
  return `
    <h3 style="margin-top:0">Honest Privacy Boundary Matrix (Zero Privacy Theater)</h3>
    <p style="color:var(--muted);font-size:0.88rem">
      ZecClear explicitly distinguishes what is cryptographically shielded on Zcash &amp; via commitments from what remains observable on public BNB Smart Chain.
    </p>
    <table class="matrix-table">
      <thead>
        <tr>
          <th>Surface / Data Element</th>
          <th>Visibility</th>
          <th>Mechanism &amp; Honest Trade-off</th>
        </tr>
      </thead>
      <tbody>
        <tr>
          <td>Payer's ZEC balance &amp; UTXO history</td>
          <td><span class="status-pill ok">Shielded</span></td>
          <td>NoirWallet enforces <code>fundingSource: 'shielded'</code> (Sapling/Orchard pool); transparent UTXOs are never linked.</td>
        </tr>
        <tr>
          <td>Invoice ID, ZEC amount, memo &amp; line items</td>
          <td><span class="status-pill ok">Hidden On-Chain</span></td>
          <td>Only <code>invoiceCommitment = keccak256(abi.encode(invoiceId, zats, memo, salt))</code> and Merkle <code>receiptRoot</code> touch BSC.</td>
        </tr>
        <tr>
          <td>Audit / Accounting proof of payment</td>
          <td><span class="status-pill ok">Selective Disclosure</span></td>
          <td>Sorted-pair Merkle proofs verify chosen fields via <code>verifyReceiptLeaf()</code> while redacting all unchecked fields.</td>
        </tr>
        <tr>
          <td>Fresh 0-nonce BNB recipient linkage</td>
          <td><span class="status-pill ok">Gasless Relayer</span></td>
          <td>Any relayer can submit <code>claimPayment()</code> (bounded by <code>maxRelayerFee</code>), delivering BNB to a 0-nonce wallet with no prior CEX/faucet gas link.</td>
        </tr>
        <tr>
          <td>BSC escrow BNB amount &amp; settlement timestamp</td>
          <td><span class="status-pill warn">Public on BSC</span></td>
          <td>Native BNB transfers on public BSC are visible. High-correlation amounts settled immediately could allow timing analysis unless batched or delayed.</td>
        </tr>
      </tbody>
    </table>
  `;
}

function render() {
  const app = document.getElementById('app');
  if (!app) return;

  app.innerHTML = `
    <div class="shell">
      <header class="topbar">
        <div class="brand">
          ${LOGO_SVG}
          <div>
            <div class="brand-title">ZecClear</div>
            <div class="brand-sub">Shielded ZEC → BNB Smart Chain Payment &amp; Selective-Disclosure Rail</div>
          </div>
        </div>
        <div class="badges">
          <span class="badge gold">Shielded Labs × NoirWallet Track</span>
          <span class="badge emerald">Sourcify exact_match · BSC Testnet 97</span>
          <span class="badge">@noir-wallet/sdk v2.2.1</span>
        </div>
      </header>

      <section class="hero">
        <div class="hero-card">
          <h1>Pay BNB Smart Chain recipients from shielded ZEC — with selective-disclosure receipts.</h1>
          <p>
            ZecClear combines Noir Wallet's v2 shielded ZEC rail, ZIP-321 payment URIs, SHA-256 atomic HTLC escrow on BNB Smart Chain, gasless 0-nonce relayer payouts, and on-chain verifiable Merkle selective-disclosure receipts.
          </p>
          <div class="btn-row">
            <a class="btn primary" target="_blank" rel="noopener" href="https://testnet.bscscan.com/address/${ZECCLEAR_CONTRACT_ADDRESS}">Live BSC Testnet Contract</a>
            <a class="btn" target="_blank" rel="noopener" href="https://github.com/silizabusiness/zecclear-bnb">GitHub Repository</a>
          </div>
        </div>

        <div class="hero-card">
          <div class="stats-grid">
            <div class="stat">
              <div class="stat-label">Escrow Contract (BSC 97)</div>
              <div class="stat-val">${ZECCLEAR_CONTRACT_ADDRESS.slice(0, 10)}…${ZECCLEAR_CONTRACT_ADDRESS.slice(-6)}</div>
            </div>
            <div class="stat">
              <div class="stat-label">Verification</div>
              <div class="stat-val" style="color:var(--emerald)">Sourcify exact_match</div>
            </div>
            <div class="stat">
              <div class="stat-label">Hashlock Primitive</div>
              <div class="stat-val">SHA-256 (0x02 ↔ OP_SHA256)</div>
            </div>
            <div class="stat">
              <div class="stat-label">NoirWallet SDK</div>
              <div class="stat-val">${state.noirInstalled ? `Extension v${state.noirVersion ?? '2'}` : 'v2.2.1 + Sandbox'}</div>
            </div>
          </div>
        </div>
      </section>

      ${state.statusBanner ? `<div style="margin-bottom:14px"><span class="status-pill ok">${esc(state.statusBanner)}</span></div>` : ''}

      <nav class="tabs" role="tablist">
        <button class="tab-btn ${state.tab === 'invoice' ? 'active' : ''}" data-tab="invoice">1. Shielded Invoice &amp; NoirWallet</button>
        <button class="tab-btn ${state.tab === 'settlement' ? 'active' : ''}" data-tab="settlement">2. BSC Testnet Settlement</button>
        <button class="tab-btn ${state.tab === 'disclosure' ? 'active' : ''}" data-tab="disclosure">3. Selective-Disclosure Receipt</button>
        <button class="tab-btn ${state.tab === 'privacy' ? 'active' : ''}" data-tab="privacy">4. Privacy Boundary Matrix</button>
      </nav>

      <main class="panel">
        ${state.tab === 'invoice' ? renderInvoiceTab() : ''}
        ${state.tab === 'settlement' ? renderSettlementTab() : ''}
        ${state.tab === 'disclosure' ? renderDisclosureTab() : ''}
        ${state.tab === 'privacy' ? renderPrivacyTab() : ''}
      </main>

      <footer class="footer">
        <div>ZecClear · Built for BNB Privacy Hackathon (Shielded Labs × NoirWallet Track)</div>
        <div>Exact BigInt zatoshis · Zero float drift · MIT License</div>
      </footer>
    </div>
  `;

  bindEvents();
}

function bindEvents() {
  document.querySelectorAll<HTMLButtonElement>('.tab-btn').forEach((btn) => {
    btn.onclick = () => {
      state.tab = btn.dataset.tab as TabKey;
      render();
      if (state.tab === 'invoice') void drawQrIfPresent();
    };
  });

  const btnConnectNoir = document.getElementById('btn-connect-noir');
  if (btnConnectNoir) {
    btnConnectNoir.onclick = async () => {
      state.session = await connectNoirOrSandbox(false);
      state.statusBanner = `Connected (${state.session.mode}) — shielded pool active.`;
      render();
    };
  }

  const btnConnectSandbox = document.getElementById('btn-connect-sandbox');
  if (btnConnectSandbox) {
    btnConnectSandbox.onclick = async () => {
      state.session = await connectNoirOrSandbox(true);
      state.statusBanner = 'NoirWallet Sandbox session active (v2.2.1 type parity).';
      render();
    };
  }

  const linkInspect = document.getElementById('link-inspect-bsc');
  if (linkInspect) {
    linkInspect.onclick = (e) => {
      e.preventDefault();
      const addr = (document.getElementById('in-bnb-recipient') as HTMLInputElement)?.value ?? '';
      void handleInspectRecipient(addr);
    };
  }

  const btnGen = document.getElementById('btn-generate-order');
  if (btnGen) {
    btnGen.onclick = async () => {
      try {
        await handleCreateInvoice({
          invoiceId: (document.getElementById('in-invoice-id') as HTMLInputElement).value,
          zecAmount: (document.getElementById('in-zec-amount') as HTMLInputElement).value,
          bnbRecipient: (document.getElementById('in-bnb-recipient') as HTMLInputElement).value,
          bnbAmount: (document.getElementById('in-bnb-amount') as HTMLInputElement).value,
          memo: (document.getElementById('in-memo') as HTMLInputElement).value,
        });
      } catch (err) {
        state.statusBanner = `Error: ${err instanceof Error ? err.message : String(err)}`;
        render();
      }
    };
  }

  const btnSendNoir = document.getElementById('btn-send-noir');
  if (btnSendNoir) {
    btnSendNoir.onclick = async () => {
      if (!state.session || !state.order) return;
      const res = await sendShieldedZecPayment({
        session: state.session,
        to: state.session.shieldedAddress,
        amount: state.order.zecAmount,
        memo: `ZecClear:${state.order.invoiceId}:${state.order.hashlock.slice(0, 14)}`,
        fundingSource: 'shielded',
      });
      state.order.zecTxid = res.txid;
      // Rebuild receipt with real shielded ZEC txid
      const updatedFields = state.order.receipt.fields.map((f) =>
        f.key === 'zecTxHash' ? { key: f.key, value: res.txid } : f
      );
      state.order.receipt = buildSelectiveDisclosureReceipt(updatedFields);
      state.exportedBundle = exportSelectiveDisclosureBundle({
        orderId: state.order.orderId,
        receipt: state.order.receipt,
        revealKeys: [...state.revealKeys],
      });
      state.statusBanner = `Shielded ZEC sent (${res.mode}) — txid ${res.txid.slice(0, 16)}… Receipt Merkle root updated.`;
      render();
      await drawQrIfPresent();
    };
  }

  const btnRefresh = document.getElementById('btn-refresh-bsc');
  if (btnRefresh) btnRefresh.onclick = () => void refreshBscContract();

  const btnVerPreimage = document.getElementById('btn-verify-preimage');
  if (btnVerPreimage) {
    btnVerPreimage.onclick = async () => {
      const p = (document.getElementById('ver-preimage') as HTMLInputElement).value.trim() as `0x${string}`;
      const h = (document.getElementById('ver-hashlock') as HTMLInputElement).value.trim() as `0x${string}`;
      const out = document.getElementById('preimage-ver-out');
      if (!out) return;
      try {
        const ok = await verifyPreimage(p, h);
        out.innerHTML = ok
          ? '<span class="status-pill ok">MATCH — sha256(preimage) === hashlock (ready for claimPayment)</span>'
          : '<span class="status-pill err">MISMATCH — preimage does not match hashlock</span>';
      } catch (err) {
        out.innerHTML = `<span class="status-pill err">${esc(err instanceof Error ? err.message : String(err))}</span>`;
      }
    };
  }

  document.querySelectorAll<HTMLInputElement>('.sd-toggle').forEach((cb) => {
    cb.onchange = () => {
      const key = cb.dataset.key!;
      if (cb.checked) state.revealKeys.add(key);
      else state.revealKeys.delete(key);
      if (state.order) {
        state.exportedBundle = exportSelectiveDisclosureBundle({
          orderId: state.order.orderId,
          receipt: state.order.receipt,
          revealKeys: [...state.revealKeys],
        });
      }
      state.verifyResult = null;
      render();
    };
  });

  const btnVerBundle = document.getElementById('btn-verify-bundle');
  if (btnVerBundle) {
    btnVerBundle.onclick = () => {
      if (!state.exportedBundle) return;
      const res = verifySelectiveDisclosureBundle(state.exportedBundle);
      state.verifyResult = res.valid
        ? `VERIFIED: ${res.checked}/${res.checked} disclosed fields match Merkle root (${state.exportedBundle.redactedKeys.length} fields remained hidden).`
        : `FAILED: ${res.failedKeys.join(', ')}`;
      render();
    };
  }
}

async function boot() {
  const det = detectNoirWalletExtension();
  state.noirInstalled = det.installed;
  state.noirVersion = det.version;
  try {
    const silent = await checkSilentNoirConnection();
    if (silent) state.session = silent;
  } catch {
    // Silent check failed; user can connect manually
  }
  render();
  void refreshBscContract();
}

void boot();

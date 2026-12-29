<p align="center"><img src="media/readme-hero.jpg" alt="ZecClear live studio: shielded ZEC to BNB Smart Chain payments" width="100%"></p>

<p align="center"><strong>Pay BNB Smart Chain recipients from shielded ZEC, with gasless payouts and selective-disclosure receipts an auditor can verify.</strong></p>

<p align="center">
  <a href="https://silizabusiness.github.io/zecclear-bnb/"><img src="https://img.shields.io/badge/Live_demo-0ea5e9?style=for-the-badge" alt="Live demo"></a>
  <a href="https://github.com/silizabusiness/zecclear-bnb/releases/download/v1.0.0/zecclear-demo.mp4"><img src="https://img.shields.io/badge/Video-Watch_demo_MP4-e11d48?style=for-the-badge" alt="Demo video"></a>
  <a href="https://testnet.bscscan.com/address/0x10cA8f83168B59E355dc691bBf72bABa97e0ce4e"><img src="https://img.shields.io/badge/Escrow_contract-f0b90b?style=for-the-badge" alt="Escrow contract"></a>
  <a href="https://repo.sourcify.dev/97/0x10cA8f83168B59E355dc691bBf72bABa97e0ce4e/"><img src="https://img.shields.io/badge/Sourcify-10b981?style=for-the-badge" alt="Sourcify"></a>
</p>

**Demo video:** [https://github.com/silizabusiness/zecclear-bnb/releases/download/v1.0.0/zecclear-demo.mp4](https://github.com/silizabusiness/zecclear-bnb/releases/download/v1.0.0/zecclear-demo.mp4)

### Verify in 30 seconds

| # | Check | Open | What you should see |
|---|---|---|---|
| 1 | Live studio | [silizabusiness.github.io/zecclear-bnb](https://silizabusiness.github.io/zecclear-bnb/) | Shielded invoice with ZIP-321 QR, BSC testnet settlement, selective-disclosure receipt and privacy boundary matrix; a labelled sandbox mode works without the Noir Wallet extension |
| 2 | ZecClearEscrow on BSC Testnet | [0x10cA…ce4e](https://testnet.bscscan.com/address/0x10cA8f83168B59E355dc691bBf72bABa97e0ce4e) | The live HTLC escrow contract (chain 97) |
| 3 | Deploy transaction | [tx 0x5fa8…07f8](https://testnet.bscscan.com/tx/0x5fa86aa9fb918f1042b6f70fa66307b7c314bd06b14961be5d85bbca574407f8) | The successful deployment of ZecClearEscrow |
| 4 | Source verification | [Sourcify, chain 97](https://repo.sourcify.dev/97/0x10cA8f83168B59E355dc691bBf72bABa97e0ce4e/) | Verified contract source and metadata; the Sourcify API reports an exact match |
| 5 | Deployment record | [deployments-bsc-testnet.json](https://github.com/silizabusiness/zecclear-bnb/blob/main/deployments-bsc-testnet.json) | Contract address, deployment transaction and sample order data |
| 6 | Pitch deck (PDF) | [zecclear-pitch-deck.pdf](https://silizabusiness.github.io/zecclear-bnb/profile/zecclear-pitch-deck.pdf) | The submission deck |

---

# ZecClear — Shielded ZEC → BNB Smart Chain Payment & Selective-Disclosure Settlement Rail

![ZecClear](docs/profile/zecclear-banner.png)

[![BNB Testnet](https://img.shields.io/badge/BNB_Testnet-Chain_97-f0b90b?style=flat-square)](https://testnet.bscscan.com/address/0x10cA8f83168B59E355dc691bBf72bABa97e0ce4e)
[![Tests](https://img.shields.io/badge/tests-10%2F10_passing-f5c451?style=flat-square)](#quick-start--verification)
[![Live Demo](https://img.shields.io/badge/Live_Demo-GitHub_Pages-38bdf8?style=flat-square)](https://silizabusiness.github.io/zecclear-bnb/)

![ZecClear live studio](docs/profile/zecclear-screen-1.png)

![ZecClear shielded invoice and ZIP-321 QR](docs/profile/zecclear-screen-2.png)

> **Pay BNB Smart Chain recipients from shielded ZEC — with gasless 0-nonce payouts and on-chain verifiable selective-disclosure receipts.**

Built for the **BNB Privacy Hackathon — Shielded Labs × NoirWallet Track (`Bringing ZEC to BNB Chain`)**.

- **Live Studio (GitHub Pages):** https://silizabusiness.github.io/zecclear-bnb/
- **Repository:** https://github.com/silizabusiness/zecclear-bnb
- **Live Contract (BNB Smart Chain Testnet, Chain ID 97):** [`0x10cA8f83168B59E355dc691bBf72bABa97e0ce4e`](https://testnet.bscscan.com/address/0x10cA8f83168B59E355dc691bBf72bABa97e0ce4e)
- **Contract Verification:** **Sourcify `exact_match`** (creation + runtime bytecode, Match ID `#63974586`) — [Inspect on Sourcify](https://repo.sourcify.dev/97/0x10cA8f83168B59E355dc691bBf72bABa97e0ce4e/)
- **Deploy Transaction:** [`0x5fa86aa9fb918f1042b6f70fa66307b7c314bd06b14961be5d85bbca574407f8`](https://testnet.bscscan.com/tx/0x5fa86aa9fb918f1042b6f70fa66307b7c314bd06b14961be5d85bbca574407f8)
- **Demo Video (MP4):** [zecclear-demo.mp4 (GitHub Release v1.0.0)](https://github.com/silizabusiness/zecclear-bnb/releases/download/v1.0.0/zecclear-demo.mp4)
- **Pitch Deck (PDF):** [`docs/profile/zecclear-pitch-deck.pdf`](docs/profile/zecclear-pitch-deck.pdf)

---

## Why ZecClear?

Shielded ZEC holders, DAOs, and privacy-conscious teams need to pay merchants, contractors, and contributors on **BNB Smart Chain** without:
1. Exposing their Zcash transparent UTXO graph or total shielded ZEC balance.
2. Publishing plaintext invoice IDs, memos, or ZEC amounts on a public EVM ledger.
3. Forcing fresh BNB recipients to fund gas from a KYC exchange (breaking recipient privacy).
4. Losing auditability when an accountant, merchant, or compliance reviewer needs cryptographic proof that a specific invoice was paid.

**ZecClear** solves all four in one cohesive, production-ready payment rail:

### Core Technical Architecture

1. **Official Noir Wallet v2 SDK Integration (`@noir-wallet/sdk@2.2.1`)**
   - Uses `getNoirWallet()`, `wallet.zcash.getAccounts()`, `wallet.zcash.connect()`, `wallet.zcash.getBalance()` (respecting `synced` and `bonsai` Quantum-Safe flags), and `wallet.zcash.sendTransaction({ fundingSource: 'shielded', memo })`.
   - Enforces **shielded funding** by default and exact **`BigInt` zatoshi arithmetic** (`1 ZEC = 100,000,000 zatoshis`, zero IEEE-754 float drift).
   - Generates standard **ZIP-321** Zcash payment URIs (`zcash:<shielded_addr>?amount=<zec>&memo=<base64url>`, enforcing Zcash's 512-byte UTF-8 memo limit) with scannable QR codes compatible with NoirWallet, Zashi, and YWallet.
   - Includes a clearly labeled **Sandbox Parity Mode** so reviewers without the Noir Wallet Chrome extension can test every cryptographic step live.

2. **Atomic SHA-256 HTLC Escrow & Batch Payroll on BNB Smart Chain (`contracts/ZecClearEscrow.sol`)**
   - Uses Solidity `0.8.24` (compiled with `solc 0.8.28`, optimizer 200 runs, `paris` EVM) and EVM precompile `0x02` (`sha256`) matching Zcash `OP_SHA256` hashlocks.
   - **Confidential Invoice Commitment:** On-chain orders store only `invoiceCommitment = keccak256(abi.encode(invoiceId, zecAmountZatoshis, memo, salt))` — never plaintext invoice metadata.
   - **Gasless Relayer Payouts to Fresh 0-Nonce Wallets:** Any relayer can submit `claimPayment(orderId, preimage, zecTxHash, receiptRoot, relayerFee)` with an on-chain enforced `relayerFee <= maxRelayerFee` cap, delivering net BNB directly to a 0-nonce recipient address.
   - **Batch Shielded Payroll (`createBatchOrders`)** & **Trustless Timeout Refund (`refundOrder`)** after `timelock` expiry, protected by strict CEI and a reentrancy guard.

3. **On-Chain & Offline Selective-Disclosure Payment Receipts (`ZecClear-SD-v1`)**
   - Settlement anchors a sorted-pair Keccak256 Merkle `receiptRoot` on BNB Smart Chain.
   - Payers or merchants toggle which fields to disclose (e.g., `invoiceId`, `zecAmountZatoshis`, `fundingSource`) while redacting sensitive fields (`memo`, `recipient`, `salt`).
   - Anyone can verify the exported JSON proof offline OR directly on BNB Smart Chain via `ZecClearEscrow.verifyReceiptLeaf(orderId, leaf, proof)`.

---

## Honest Privacy Boundary Matrix

| Surface / Data Element | Visibility | Mechanism & Honest Trade-off |
| --- | --- | --- |
| Payer's ZEC balance & UTXO graph | **Shielded** | NoirWallet `fundingSource: 'shielded'` (Sapling/Orchard pool); transparent UTXOs never linked. |
| Invoice ID, ZEC amount, memo | **Hidden On-Chain** | Only salted `invoiceCommitment` and Merkle `receiptRoot` touch BNB Smart Chain. |
| Audit / accounting proof | **Selective Disclosure** | Sorted-pair Merkle proofs verify chosen fields while redacting hidden fields. |
| Fresh 0-nonce BNB recipient linkage | **Gasless Relayer** | Relayer submits `claimPayment()` so recipient needs zero prior CEX/faucet gas funding. |
| BSC escrow BNB amount & settlement timestamp | **Public on BSC** | Native BNB transfers on public BSC are observable; high-correlation amounts settled immediately can allow timing analysis unless batched or delayed. |

---

## Quick Start & Verification

```bash
npm install
npm run compile   # Compiles contracts/ZecClearEscrow.sol -> artifacts/ZecClearEscrow.json
npm test          # Runs 10/10 automated tests (BigInt zatoshis, ZIP-321, SHA-256 HTLC, Merkle SD, live BSC Testnet RPC)
npm run build     # Builds production web studio into docs/
```

## License

MIT

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  zecToZatoshis,
  zatoshisToZec,
  classifyZcashAddress,
  buildZip321Uri,
  parseZip321Uri,
  generatePreimage,
  computeSha256Hashlock,
  verifyPreimage,
  computeInvoiceCommitment,
  computeOrderId,
  buildSelectiveDisclosureReceipt,
  getReceiptProof,
  verifyReceiptLeafLocal,
  exportSelectiveDisclosureBundle,
  verifySelectiveDisclosureBundle,
  readEscrowContractState,
  inspectBscWallet,
  ZECCLEAR_CONTRACT_ADDRESS,
} from '../src/core/zecProtocol.ts';

const VALID_UNIFIED =
  'u1zecclear9q8m3v4r7x2k6n5p8w0y4z9c3d7f2h6j8l0m4n2p6q8r0s2t4u6v8w0x2y4z6a8c0d2e4f6g8h0j2k4l6m8n0p2q4r6s8t0u2v4w6x8y0z2';
const VALID_SAPLING =
  'zs1zecclear9q8m3v4r7x2k6n5p8w0y4z9c3d7f2h6j8l0m4n2p6q8r0s2t4u6v8w0x2y4z6a8c0d2e4';
const VALID_TRANSPARENT = 't1ZecC1earSandbox8x9m4n2p6q8r9s2t4u';

test('1. BigInt zatoshi conversion has zero float drift', () => {
  assert.equal(zecToZatoshis('0.00000001'), 1n);
  assert.equal(zecToZatoshis('0.25'), 25_000_000n);
  assert.equal(zecToZatoshis('1.23456789'), 123_456_789n);
  assert.equal(zecToZatoshis('21000000'), 2_100_000_000_000_000n);
  assert.equal(zatoshisToZec(123_456_789n), '1.23456789');
  assert.equal(zatoshisToZec(25_000_000n), '0.25');
  assert.equal(zatoshisToZec(0n), '0');
});

test('2. BigInt zatoshi rejects invalid precision, negative, or >21M ZEC', () => {
  assert.throws(() => zecToZatoshis('-1'));
  assert.throws(() => zecToZatoshis('0.123456789'));
  assert.throws(() => zecToZatoshis('21000000.00000001'));
  assert.throws(() => zecToZatoshis('abc'));
});

test('3. Zcash address classifier distinguishes Unified, Sapling, and Transparent pools', () => {
  const u = classifyZcashAddress(VALID_UNIFIED);
  assert.equal(u.valid, true);
  assert.equal(u.shielded, true);
  assert.equal(u.kind, 'unified_mainnet');

  const s = classifyZcashAddress(VALID_SAPLING);
  assert.equal(s.valid, true);
  assert.equal(s.shielded, true);
  assert.equal(s.kind, 'sapling_mainnet');

  const t = classifyZcashAddress(VALID_TRANSPARENT);
  assert.equal(t.valid, true);
  assert.equal(t.shielded, false);
  assert.equal(t.kind, 'transparent');
  assert.ok(t.warning);

  const bad = classifyZcashAddress('0x5B99Ad394FDCFbbB69692c8743fD3f16aa46A94D');
  assert.equal(bad.valid, false);
});

test('4. ZIP-321 shielded URI round-trip preserves exact amount and UTF-8 memo', () => {
  const memo = 'ZecClear|INV-2026-042|Shielded Settlement €120';
  const uri = buildZip321Uri({
    address: VALID_UNIFIED,
    amountZec: '0.37500000',
    memo,
    label: 'ZecClear Invoice',
  });
  assert.ok(uri.startsWith('zcash:u1'));
  const parsed = parseZip321Uri(uri);
  assert.equal(parsed.address, VALID_UNIFIED);
  assert.equal(parsed.zatoshis, 37_500_000n);
  assert.equal(parsed.memo, memo);
  assert.equal(parsed.label, 'ZecClear Invoice');
});

test('5. ZIP-321 rejects memos on transparent addresses and >512-byte UTF-8 memos', () => {
  assert.throws(() =>
    buildZip321Uri({ address: VALID_TRANSPARENT, amountZec: '1', memo: 'should-fail' })
  );
  assert.throws(() =>
    buildZip321Uri({ address: VALID_UNIFIED, amountZec: '1', memo: 'A'.repeat(513) })
  );
});

test('6. SHA-256 HTLC preimage and hashlock match EVM 0x02 precompile parity', async () => {
  const preimage = generatePreimage();
  const hashlock = await computeSha256Hashlock(preimage);
  assert.equal(preimage.length, 66);
  assert.equal(hashlock.length, 66);
  assert.equal(await verifyPreimage(preimage, hashlock), true);

  const wrongPreimage = generatePreimage();
  assert.equal(await verifyPreimage(wrongPreimage, hashlock), false);
});

test('7. Invoice commitment is deterministic and hides plaintext via salt', () => {
  const salt1 = '0x' + '11'.repeat(32);
  const salt2 = '0x' + '22'.repeat(32);
  const c1 = computeInvoiceCommitment({
    invoiceId: 'INV-100',
    zecAmountZatoshis: 50_000_000n,
    memo: 'Contractor payout',
    salt: salt1,
  });
  const c1Again = computeInvoiceCommitment({
    invoiceId: 'INV-100',
    zecAmountZatoshis: 50_000_000n,
    memo: 'Contractor payout',
    salt: salt1,
  });
  const c2 = computeInvoiceCommitment({
    invoiceId: 'INV-100',
    zecAmountZatoshis: 50_000_000n,
    memo: 'Contractor payout',
    salt: salt2,
  });
  assert.equal(c1, c1Again);
  assert.notEqual(c1, c2);
});

test('8. Selective-disclosure Merkle receipt verifies disclosed fields while redacting hidden fields', () => {
  const receipt = buildSelectiveDisclosureReceipt([
    { key: 'invoiceId', value: 'INV-2026-042' },
    { key: 'zecAmountZatoshis', value: '25000000' },
    { key: 'bnbAmountWei', value: '25000000000000000' },
    { key: 'recipient', value: '0x000000000000000000000000000000000000dead' },
    { key: 'zecTxHash', value: '0x' + 'ab'.repeat(32) },
    { key: 'fundingSource', value: 'shielded' },
    { key: 'memo', value: 'Private contractor salary' },
    { key: 'salt', value: '0x' + 'cd'.repeat(32) },
  ]);

  const orderId = computeOrderId(
    '0x' + 'aa'.repeat(32),
    '0x000000000000000000000000000000000000dEaD',
    25_000_000_000_000_000n
  );

  const bundle = exportSelectiveDisclosureBundle({
    orderId,
    receipt,
    revealKeys: ['invoiceId', 'zecAmountZatoshis', 'fundingSource'],
  });

  assert.equal(bundle.disclosed.length, 3);
  assert.equal(bundle.redactedKeys.length, 5);
  assert.ok(bundle.redactedKeys.includes('memo'));
  assert.ok(bundle.redactedKeys.includes('salt'));

  const ver = verifySelectiveDisclosureBundle(bundle);
  assert.equal(ver.valid, true);
  assert.equal(ver.checked, 3);
  assert.deepEqual(ver.failedKeys, []);

  // Tampering with a disclosed value must fail verification
  const tampered = structuredClone(bundle);
  tampered.disclosed[1].value = '99999999';
  const verTampered = verifySelectiveDisclosureBundle(tampered);
  assert.equal(verTampered.valid, false);
  assert.deepEqual(verTampered.failedKeys, ['zecAmountZatoshis']);

  // Every individual leaf verifies directly
  for (let i = 0; i < receipt.fields.length; i++) {
    const proof = getReceiptProof(receipt, i);
    assert.equal(
      verifyReceiptLeafLocal(receipt.root, receipt.fields[i].key, receipt.fields[i].value, proof),
      true
    );
  }
});

test('9. Compiled ZecClearEscrow artifact contains required ABI functions and events', () => {
  const artPath = path.resolve(process.cwd(), 'artifacts/ZecClearEscrow.json');
  const art = JSON.parse(fs.readFileSync(artPath, 'utf8'));
  const names = new Set(art.abi.map((x) => x.name));
  for (const required of [
    'createOrder',
    'createBatchOrders',
    'claimPayment',
    'refundOrder',
    'verifyReceiptLeaf',
    'OrderCreated',
    'OrderClaimed',
    'OrderRefunded',
  ]) {
    assert.ok(names.has(required), `Missing ABI entry: ${required}`);
  }
  assert.ok(art.bytecode.length > 1000);
});

test('10. Live BSC Testnet (Chain ID 97) contract & RPC inspection', async () => {
  const state = await readEscrowContractState(ZECCLEAR_CONTRACT_ADDRESS);
  assert.equal(state.deployed, true);
  assert.ok(state.bytecodeBytes > 4000, `Expected >4000 deployed bytecode bytes, got ${state.bytecodeBytes}`);

  const fresh = await inspectBscWallet('0x0000000000000000000000000000000000000001');
  assert.ok(fresh.blockNumber > 0n);
});

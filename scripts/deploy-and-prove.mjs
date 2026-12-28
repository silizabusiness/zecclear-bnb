import fs from 'node:fs';
import path from 'node:path';
import { createPublicClient, createWalletClient, http } from 'viem';
import { privateKeyToAccount } from 'viem/accounts';
import { bscTestnet } from 'viem/chains';

const rawPk = process.env.DEPLOYER_PRIVATE_KEY;
if (!rawPk) {
  console.error('Set DEPLOYER_PRIVATE_KEY environment variable to deploy ZecClearEscrow.');
  process.exit(1);
}
const pk = rawPk.startsWith('0x') ? rawPk : `0x${rawPk}`;
const account = privateKeyToAccount(pk);
const artifact = JSON.parse(fs.readFileSync(path.resolve('artifacts/ZecClearEscrow.json'), 'utf8'));
const rpc = process.env.BSC_TESTNET_RPC || 'https://data-seed-prebsc-1-s1.binance.org:8545';

const publicClient = createPublicClient({ chain: bscTestnet, transport: http(rpc) });
const walletClient = createWalletClient({ account, chain: bscTestnet, transport: http(rpc) });

const hash = await walletClient.deployContract({
  abi: artifact.abi,
  bytecode: artifact.bytecode,
});
console.log('Deploy TX:', hash);
const receipt = await publicClient.waitForTransactionReceipt({ hash });
console.log('Deployed ZecClearEscrow at:', receipt.contractAddress, '| status:', receipt.status);


import fs from 'node:fs';
import path from 'node:path';
import solc from 'solc';

const root = '/workspace/tareas-pago/bnb-shielded-zec/zecclear-bnb';
const source = fs.readFileSync(path.join(root, 'contracts/ZecClearEscrow.sol'), 'utf8');

const input = {
  language: 'Solidity',
  sources: {
    'ZecClearEscrow.sol': { content: source },
  },
  settings: {
    optimizer: { enabled: true, runs: 200 },
    evmVersion: 'paris',
    outputSelection: {
      '*': {
        '*': ['abi', 'evm.bytecode', 'evm.deployedBytecode', 'metadata'],
      },
    },
  },
};

const output = JSON.parse(solc.compile(JSON.stringify(input)));
if (output.errors) {
  for (const err of output.errors) {
    console.error(err.formattedMessage);
    if (err.severity === 'error') process.exit(1);
  }
}

const contract = output.contracts['ZecClearEscrow.sol']['ZecClearEscrow'];
const artifact = {
  contractName: 'ZecClearEscrow',
  compilerVersion: solc.version(),
  abi: contract.abi,
  bytecode: '0x' + contract.evm.bytecode.object,
  deployedBytecode: '0x' + contract.evm.deployedBytecode.object,
  metadata: contract.metadata,
  standardJsonInput: input,
};

fs.mkdirSync(path.join(root, 'artifacts'), { recursive: true });
fs.writeFileSync(path.join(root, 'artifacts/ZecClearEscrow.json'), JSON.stringify(artifact, null, 2));
console.log('Compiled ZecClearEscrow successfully!');
console.log('Compiler:', solc.version());
console.log('Bytecode bytes:', contract.evm.bytecode.object.length / 2);
console.log('Deployed bytecode bytes:', contract.evm.deployedBytecode.object.length / 2);

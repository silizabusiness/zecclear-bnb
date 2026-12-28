
import fs from 'node:fs';
import path from 'node:path';

const root = '/workspace/tareas-pago/bnb-shielded-zec/zecclear-bnb';
const artifact = JSON.parse(fs.readFileSync(path.join(root, 'artifacts/ZecClearEscrow.json'), 'utf8'));

const body = {
  stdJsonInput: artifact.standardJsonInput,
  compilerVersion: artifact.compilerVersion.replace('.Emscripten.clang', ''),
  contractIdentifier: 'ZecClearEscrow.sol:ZecClearEscrow',
};

const res = await fetch('https://sourcify.dev/server/v2/verify/97/0x10ca8f83168b59e355dc691bbf72baba97e0ce4e', {
  method: 'POST',
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify(body),
});
console.log('Sourcify v2 status:', res.status);
const text = await res.text();
console.log(text);

if (res.ok) {
  const { verificationId } = JSON.parse(text);
  if (verificationId) {
    await new Promise(r => setTimeout(r, 3000));
    const check = await fetch(`https://sourcify.dev/server/v2/verify/${verificationId}`);
    console.log('Sourcify v2 job result:', check.status, await check.text());
  }
}

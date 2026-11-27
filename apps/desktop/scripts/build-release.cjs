const path = require('path');
const crypto = require('crypto');
const cp = require('child_process');
const fs = require('fs');
const root = path.resolve(__dirname, '../../..');
require(path.join(root, 'apps/api/node_modules/dotenv')).config({ path: path.join(root, 'apps/api/.env') });
// Earlier installers contained the legacy secret. Use a fresh, independent
// vendor secret for public-key licenses; retain it locally for future releases.
const vendorDir = path.join(root, '.build-tools/vendor-tools');
fs.mkdirSync(vendorDir, { recursive: true });
const vendorSecretPath = path.join(vendorDir, 'license-secret.txt');
if (!fs.existsSync(vendorSecretPath)) fs.writeFileSync(vendorSecretPath, crypto.randomBytes(48).toString('hex'), { flag: 'wx', mode: 0o600 });
const seed = crypto.createHash('sha256').update(fs.readFileSync(vendorSecretPath, 'utf8').trim()).digest();
const privateKey = crypto.createPrivateKey({ key: Buffer.concat([Buffer.from('302e020100300506032b657004220420', 'hex'), seed]), type: 'pkcs8', format: 'der' });
process.env.LICENSE_PUBLIC_KEY = crypto.createPublicKey(privateKey).export({ type: 'spki', format: 'der' }).subarray(-32).toString('hex');
// The master secret is not forwarded to the desktop compiler or installer.
delete process.env.LICENSE_SECRET;
// API development settings must not make Vite ship React's development build.
process.env.NODE_ENV = 'production';
for (const [args, cwd] of [[['run', 'build:sidecar'], 'apps/api'], [['run', 'build'], 'apps/desktop']]) {
  const result = cp.spawnSync('npm.cmd', args, { cwd: path.join(root, cwd), env: process.env, stdio: 'inherit', shell: true });
  if (result.status !== 0) process.exit(result.status || 1);
}

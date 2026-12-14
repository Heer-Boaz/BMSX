import { execFileSync } from 'node:child_process';
import { createHash, X509Certificate } from 'node:crypto';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { getCACertificates, setDefaultCACertificates } from 'node:tls';

// Exercise the real certificate task without touching the developer's CA.
export const testConfig = mkdtempSync(join(tmpdir(), 'bmsx-test-https-'));
process.once('exit', () => rmSync(testConfig, { recursive: true, force: true }));
execFileSync(process.execPath, [resolve('scripts/dev/setup_https.mjs')], {
	env: { ...process.env, XDG_CONFIG_HOME: testConfig }, stdio: 'pipe',
});
const directory = join(testConfig, 'bmsx', 'https');
export const testCredentials = {
	cert: readFileSync(join(directory, 'cert.pem')),
	key: readFileSync(join(directory, 'key.pem')),
};
setDefaultCACertificates([...getCACertificates('default'), readFileSync(join(directory, 'rootCA.pem'), 'utf8')]);

// Chromium has its own trust store. Pin only this worker's ephemeral server key.
const spki = new X509Certificate(testCredentials.cert).publicKey.export({ type: 'spki', format: 'der' });
export const chromiumCertificate = '--ignore-certificate-errors-spki-list=' + createHash('sha256').update(spki).digest('base64');

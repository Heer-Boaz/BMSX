import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { X509Certificate } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import test from 'node:test';
import { testConfig, testCredentials } from '../helpers/https_fixture.mjs';

test('a new Wi-Fi address renews the server certificate without changing device trust', () => {
	const directory = join(testConfig, 'bmsx', 'https');
	const root = new X509Certificate(readFileSync(join(directory, 'BMSX.cer')));
	const options = { env: { ...process.env, XDG_CONFIG_HOME: testConfig }, stdio: 'pipe' };
	const setup = 'scripts/dev/setup_https.mjs';
	const file = join(directory, 'cert.pem');
	execFileSync(process.execPath, [setup], options);
	assert.deepEqual(readFileSync(file), testCredentials.cert);
	execFileSync(process.execPath, [setup, '192.0.2.42'], options);
	const renewed = new X509Certificate(readFileSync(file));
	assert.equal(renewed.checkIP('192.0.2.42'), '192.0.2.42');
	assert.equal(renewed.checkHost('localhost'), 'localhost');
	assert.equal(renewed.verify(root.publicKey), true);
	assert.deepEqual(readFileSync(join(directory, 'BMSX.cer')), root.raw);
});

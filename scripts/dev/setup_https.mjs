import { execFileSync } from 'node:child_process';
import { X509Certificate } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { isIP } from 'node:net';
import { hostname } from 'node:os';
import { join } from 'node:path';
import { getLocalIPs, httpsDirectory } from './https.mjs';

// Never put signing keys in dist or the Studio workspace. Device trust is an
// explicit user action; DHCP changes only require a new leaf, not a new root.
process.umask(0o077);
mkdirSync(httpsDirectory, { recursive: true, mode: 0o700 });
process.chdir(httpsDirectory);
if (!existsSync('rootCA.pem')) {
	execFileSync('openssl', ['req', '-new', '-x509', '-newkey', 'ec', '-pkeyopt', 'ec_paramgen_curve:prime256v1',
		'-nodes', '-sha256', '-days', '3650', '-subj', '/CN=BMSX development CA',
		'-addext', 'basicConstraints=critical,CA:TRUE,pathlen:0', '-addext', 'keyUsage=critical,keyCertSign,cRLSign',
		'-keyout', 'rootCA-key.pem', '-out', 'rootCA.pem']);
}
const root = new X509Certificate(readFileSync('rootCA.pem'));
const extra = process.argv.slice(2);
for (const ip of extra) if (!isIP(ip)) throw new Error(`Expected a LAN IP address, received ${ip}`);
const ips = [...new Set(['127.0.0.1', '::1', ...getLocalIPs(), ...extra])];
const names = ['localhost', hostname(), hostname() + '.local'];
const cert = existsSync('cert.pem') && new X509Certificate(readFileSync('cert.pem'));
if (!cert || !cert.verify(root.publicKey) || cert.validToDate.getTime() < Date.now() + 7 * 86400000
	|| !ips.every(ip => cert.checkIP(ip)) || !names.every(name => cert.checkHost(name))) {
	const san = [...names.map(name => 'DNS:' + name), ...ips.map(ip => 'IP:' + ip)].join(',');
	execFileSync('openssl', ['req', '-new', '-newkey', 'ec', '-pkeyopt', 'ec_paramgen_curve:prime256v1',
		'-nodes', '-keyout', 'key.pem', '-subj', '/CN=localhost', '-out', 'server.csr']);
	execFileSync('openssl', ['x509', '-req', '-in', 'server.csr', '-CA', 'rootCA.pem', '-CAkey', 'rootCA-key.pem',
		'-days', '90', '-sha256', '-out', 'cert.pem', '-extfile', '-'], {
		input: 'basicConstraints=critical,CA:FALSE\nkeyUsage=critical,digitalSignature\nextendedKeyUsage=serverAuth\nsubjectAltName=' + san + '\n',
	});
}
if (!existsSync('BMSX.cer') || !root.raw.equals(readFileSync('BMSX.cer'))) writeFileSync('BMSX.cer', root.raw);
console.log('Trust only this public development certificate on your test devices:', join(httpsDirectory, 'BMSX.cer'));
console.log('SHA-256:', root.fingerprint256);

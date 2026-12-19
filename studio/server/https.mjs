import { readFileSync } from 'node:fs';
import { homedir, networkInterfaces } from 'node:os';
import { join } from 'node:path';

export const httpsDirectory = join(process.env.XDG_CONFIG_HOME ?? join(homedir(), '.config'), 'bmsx', 'https');

export function serverCredentials() {
	return {
		cert: readFileSync(join(httpsDirectory, 'cert.pem')),
		key: readFileSync(join(httpsDirectory, 'key.pem')),
	};
}

export function getLocalIPs() {
	const addresses = [];
	for (const devices of Object.values(networkInterfaces())) {
		for (const device of devices) {
			if (device.family === 'IPv4' && !device.internal) addresses.push(device.address);
		}
	}
	return addresses;
}

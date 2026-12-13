import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { once } from 'node:events';
import { createServer } from 'node:net';
import { createInterface } from 'node:readline';
import { promisify } from 'node:util';

const execute = promisify(execFile);

/** A loopback listener that a background process of the scope under test reports its pid to. */
export async function backgroundObserver(t) {
	const connected = Promise.withResolvers();
	const sockets = new Set();
	const server = createServer(socket => {
		sockets.add(socket);
		const lines = createInterface({ input: socket });
		lines.once('line', data => { lines.close(); connected.resolve({ socket, ...JSON.parse(data) }); });
		// TerminateJobObject can reset an active TCP connection instead of FIN.
		socket.on('error', error => assert.equal(error.code, 'ECONNRESET'));
		socket.once('close', () => sockets.delete(socket));
	});
	t.after(async () => {
		// Release peers when an assertion fails too; a failing lifecycle test must not leak them.
		for (const socket of sockets) socket.end();
		await new Promise(resolve => server.close(resolve));
	});
	server.listen(0, '127.0.0.1'); await once(server, 'listening');
	return { port: server.address().port, connected: connected.promise };
}

export async function assertProcessExited(pid) {
	// OS exit is the contract. TCP's close callback can still be queued after it.
	if (process.platform === 'win32') {
		assert.throws(() => process.kill(pid, 0), { code: 'ESRCH' });
		return;
	}
	const { stdout } = await execute('ps', ['-A', '-o', 'pid=,stat=']);
	const member = stdout.split('\n').map(line => line.trim().split(/\s+/)).find(fields => Number(fields[0]) === pid);
	assert.ok(member === undefined || member[1][0] === 'Z' || member[1][0] === 'X', `process ${pid} still executes after closed`);
}

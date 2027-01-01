// The signal server of browser netplay: two browsers that open the same room find each other
// through it. It tells the first that the second has come, and passes on what either says to the
// other. It keeps nothing and sees no game data: after that the browsers talk to each other.
//
//   node scripts/netplay_signal.mjs [port]
import { WebSocketServer } from 'ws';

const rooms = new Map();
const server = new WebSocketServer({ port: Number(process.argv[2] ?? 8787) });
server.on('connection', (socket, request) => {
	const room = request.url;
	const peers = rooms.get(room) ?? [];
	if (peers.length === 2) {
		socket.close();
		return;
	}
	rooms.set(room, peers);
	peers.push(socket);
	if (peers.length === 2) peers[0].send('{"kind":"peer"}');
	socket.on('message', (data, binary) => {
		for (const peer of peers) if (peer !== socket) peer.send(data, { binary });
	});
	socket.on('close', () => {
		peers.splice(peers.indexOf(socket), 1);
		if (peers.length === 0) rooms.delete(room);
	});
});

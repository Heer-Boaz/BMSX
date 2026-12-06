// Private differential measurement, never a build input. In an otherwise
// identical copy mute just the requested score's key gains. Read only the
// ROM header, its actual directory, and a word per score, not the sound bank.
import { closeSync, constants, copyFileSync, openSync, readSync, writeSync } from 'node:fs';
import { CART_ROM_HEADER_SIZE, CART_ROM_HEADER_TOC_OFFSET, CART_ROM_HEADER_TOC_LENGTH_OFFSET } from '../../../../machine/ts/spec/bmsx/rom_package';
import { decodeRomToc } from '../../../../machine/ts/rompack/toc';

const [cart, dest, ...scores] = process.argv.slice(2);
copyFileSync(cart, dest, constants.COPYFILE_EXCL);
const fd = openSync(dest, 'r+');
try {
	const header = Buffer.alloc(CART_ROM_HEADER_SIZE);
	readSync(fd, header, 0, header.length, 0);
	const toc = Buffer.alloc(header.readUInt32LE(CART_ROM_HEADER_TOC_LENGTH_OFFSET));
	readSync(fd, toc, 0, toc.length, header.readUInt32LE(CART_ROM_HEADER_TOC_OFFSET));
	const { entries } = decodeRomToc(toc);
	const count = Buffer.alloc(4);
	for (const score of scores) {
		const entry = entries.find(e => e.resid === `ic_${score}_music`)!;
		readSync(fd, count, 0, 4, entry.start! + 12);
		const gains = Buffer.alloc(2 * count.readUInt32LE(0));
		writeSync(fd, gains, 0, gains.length, entry.start! + 36);
	}
} finally {
	closeSync(fd);
}

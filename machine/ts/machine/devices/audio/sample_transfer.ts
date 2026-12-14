import { readLE32, writeLE32 } from '../../../common/endian';
import { stepBadp } from '../../../common/badp_decoder';
import type { DmaController } from '../dma/controller';
import { DmaEndpoint } from '../dma/endpoints';
import type { AudioControllerState, ApuTransferState } from './save_state';

export function writeCapacity(t: ApuTransferState): number {
	if (t.stop || t.mode === 0 || t.mode === 3) return 0;
	return Math.min(48 - t.count, t.remaining + t.reserved - t.count);
}

export function updateRequests(dma: DmaController, t: ApuTransferState): void {
	dma.setEndpointRequests(DmaEndpoint.ApuWrite, t.mode === 1 ? 0 : writeCapacity(t),
		DmaEndpoint.ApuRead, t.mode === 3 && !t.stop ? t.count : 0);
}

export function finishTransfer(s: AudioControllerState): void {
	const t = s.transfer;
	if (!t.stop && !t.remaining && !t.count && !t.reserved) {
		++s.registers[29];
		s.registers[9] |= 32;
		s.raised |= 32;
		t.mode = 0;
	}
	if (t.stop && !t.reserved) {
		t.stop = 0;
		t.mode = 0;
		t.count = 0;
		t.remaining = 0;
	}
}

export function startTransfer(s: AudioControllerState, mode: number): void {
	const t = s.transfer;
	if (mode === 0) {
		t.stop = 1;
	} else if (t.mode === 0 && mode <= 4) {
		t.mode = mode;
		t.address = s.registers[50] & 0xffffc;
		t.decoder = s.registers[32];
		t.remaining = s.registers[27];
		t.head = 0;
	} else return;
	finishTransfer(s);
}

export function reserveTransfer(s: AudioControllerState): void {
	const t = s.transfer;
	if (t.mode === 3) {
		t.reserved = Math.min(t.remaining, Math.min(24, 48 - t.count));
		for (let i = 0; i < t.reserved; ++i) {
			const address = (t.address + 4 * i) & 0xffffc;
			t.download[i] = readLE32(s.sampleRam, address);
		}
	} else {
		t.reserved = t.mode === 4 ? (t.count >= 4 ? 4 : 0) : Math.min(t.count, 24);
	}
	t.remaining -= t.reserved;
}

export function publishTransfer(s: AudioControllerState): void {
	const t = s.transfer;
	if (t.mode === 3) {
		for (let i = 0; i < t.reserved; ++i) {
			t.fifo[(t.head + t.count) % 48] = t.download[i];
			++t.count;
		}
		t.address = (t.address + 4 * t.reserved) & 0xffffc;
	} else {
		for (let i = 0; i < t.reserved; ++i) {
			const word = t.fifo[t.head];
			t.head = (t.head + 1) % 48;
			if (t.mode === 4) {
				for (let shift = 0; shift < 32; shift += 8) {
					const byte = (word >>> shift) & 255;
					const first = stepBadp(t.decoder, byte >>> 4);
					t.decoder = stepBadp(first, byte & 15);
					const pair = (first & 65535) | (t.decoder << 16);
					writeLE32(s.sampleRam, t.address, pair);
					t.address = (t.address + 4) & 0xffffc;
				}
			} else {
				writeLE32(s.sampleRam, t.address, word);
				t.address = (t.address + 4) & 0xffffc;
			}
		}
		t.count -= t.reserved;
	}
	t.reserved = 0;
	finishTransfer(s);
}

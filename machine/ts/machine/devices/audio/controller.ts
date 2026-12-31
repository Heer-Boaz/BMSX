import { APU_SAMPLE_RAM_BYTES, APU_SAMPLE_RATE_HZ } from 'bmsx-spec/audio/apu';
import { IO_APU_FAULT_CODE, IO_APU_FAULT_DETAIL, IO_APU_FAULT_ACK, IO_APU_MUSIC_TIME,
	IO_APU_SAMPLE_SEQUENCE, IO_APU_TRANSFER_DATA, IRQ_APU } from 'bmsx-spec/bmsx/io';
import { toSignedWord } from '../../common/numeric';
import type { CPU } from '../../cpu/cpu';
import { IoWriteStorage, type Memory } from '../../memory/memory';
import { MAPPED_BUS_MASTER_DMA } from '../../memory/bus_signals';
import { DEVICE_SERVICE_APU, type DeviceScheduler } from '../../scheduler/device';
import { accrueBudgetUnits, cyclesUntilBudgetUnits } from '../../scheduler/budget';
import type { DmaController } from '../dma/controller';
import { DmaEndpoint } from '../dma/endpoints';
import type { IrqController } from '../irq/controller';
import type { ApuOutputMixer } from './output';
import type { ApuOutputRing } from './output_ring';
import { AudioControllerState, copyAudioDeviceState, copyAudioState } from './save_state';
import { publishQueue, pushRecord } from './command_fifo';
import { finishTransfer, publishTransfer, reserveTransfer, startTransfer, updateRequests, writeCapacity } from './sample_transfer';

const emptyState = new AudioControllerState();

export class AudioController {
	private readonly state = new AudioControllerState();
	private lastCycle = 0;
	private cpuHz = APU_SAMPLE_RATE_HZ;
	private held = false;
	private readonly budget = { wholeUnits: 0, carry: 0 };

	public constructor(
		private readonly memory: Memory,
		private readonly cpu: CPU,
		private readonly audioOutput: ApuOutputMixer,
		private readonly dma: DmaController,
		private readonly irq: IrqController,
		private readonly scheduler: DeviceScheduler,
	) {
		this.state.sampleRam = new Uint8Array(APU_SAMPLE_RAM_BYTES);
		this.state.effects.registers[0] = 0x40004000;
		for (let addr = IO_APU_MUSIC_TIME; addr <= IO_APU_SAMPLE_SEQUENCE; addr += 4) {
			memory.mapIoRead(addr, this, AudioController.readThunk);
			memory.mapIoWrite(addr, this, AudioController.writeThunk, IoWriteStorage.Device);
		}
		memory.mapIoRead(IO_APU_FAULT_CODE, this, AudioController.readThunk);
		memory.mapIoRead(IO_APU_FAULT_DETAIL, this, AudioController.readThunk);
		memory.mapIoWrite(IO_APU_FAULT_ACK, this, AudioController.writeThunk, IoWriteStorage.Device);
		memory.mapIoWriteReady(IO_APU_TRANSFER_DATA, AudioController.readyThunk);
	}

	private static readThunk(context: AudioController, addr: number, signals: number): number {
		return context.read(addr, signals);
	}

	private static writeThunk(context: AudioController, addr: number, word: number, signals: number): void {
		context.write(addr, word, signals);
	}

	private static readyThunk(context: AudioController, _addr: number, signals: number): boolean {
		return context.ready(signals);
	}

	public reset(): void {
		this.dispose();
		this.resetState();
		this.state.sampleRam.fill(0);
		this.lastCycle = this.scheduler.currentNowCycles();
	}

	// The RESET register: all the chip holds but its sample RAM.
	private resetState(): void {
		copyAudioDeviceState(this.state, emptyState);
		this.state.effects.registers[0] = 0x40004000;
	}

	public captureState(sampleRam: Uint8Array = new Uint8Array(APU_SAMPLE_RAM_BYTES)): AudioControllerState {
		this.synchronize(this.scheduler.currentNowCycles());
		const result = new AudioControllerState();
		result.sampleRam = sampleRam;
		copyAudioState(result, this.state);
		return result;
	}

	public restoreState(state: AudioControllerState, now: number): void {
		copyAudioState(this.state, state);
		this.lastCycle = now;
		this.audioOutput.outputRing.clear();
		this.audioOutput.rebind(this.state, this.memory);
		updateRequests(this.dma, this.state.transfer);
		this.updateIrq();
		this.schedule(now);
	}

	public synchronizeOutput(): ApuOutputRing {
		this.synchronize(this.scheduler.currentNowCycles());
		return this.audioOutput.outputRing;
	}

	private pending(): number {
		const r = this.state.registers;
		return r[9] | (r[15] ? 1 : 0) | (r[16] ? 2 : 0);
	}

	private updateIrq(): void {
		this.irq.setUserLevel(IRQ_APU, (this.pending() & this.state.registers[10]) !== 0);
	}

	private read(addr: number, signals: number): number {
		this.synchronize(this.scheduler.currentNowCycles());
		const s = this.state;
		const r = s.registers;
		if (addr === IO_APU_FAULT_CODE) return s.apuFaultCode;
		if (addr === IO_APU_FAULT_DETAIL) return s.apuFaultDetail;
		const index = (addr - IO_APU_MUSIC_TIME) >>> 2;
		const v = s.voices[r[17] & 31];
		const t = s.transfer;
		switch (index) {
			case 0: return s.music.time;
			case 1: return s.music.dest;
			case 3: return s.live.time;
			case 4: return s.live.dest;
			case 6: return s.music.count | ((256 - s.music.count) << 16);
			case 7: return s.live.count | ((32 - s.live.count) << 16);
			case 8:
				return (s.apuFaultCode ? 1 : 0) | 2 | (t.mode ? 4 : 0)
					| (t.mode !== 1 && writeCapacity(t) ? 8 : 0)
					| (t.mode === 3 && t.count && !t.stop ? 16 : 0)
					| (s.music.count === 256 ? 32 : 0) | (s.live.count === 32 ? 64 : 0)
					| (!s.music.count ? 128 : 0) | (!s.live.count ? 256 : 0);
			case 9: return this.pending();
			case 18: return v.publishedPos;
			case 19: return v.publishedEnv;
			case 20: return v.publishedStep;
			case 21: return v.endTag;
			case 22: return v.endTime;
			case 28: return t.remaining;
			case 30: return t.count;
			case 31: return v.publishedFrac;
			case 51:
				if ((signals & MAPPED_BUS_MASTER_DMA) && t.mode === 3) {
					r[51] = t.fifo[t.head];
					t.head = (t.head + 1) % 48;
					--t.count;
					finishTransfer(s);
					updateRequests(this.dma, t);
					this.updateIrq();
				}
				return r[51];
			case 55: return s.musicWords[s.music.head * 3];
			case 56: return s.sampleSequence >>> 0;
			default: return r[index];
		}
	}

	private write(addr: number, word: number, signals: number): void {
		const now = this.scheduler.currentNowCycles();
		this.synchronize(now);
		const s = this.state;
		const r = s.registers;
		if (addr === IO_APU_FAULT_ACK) {
			s.apuFaultCode = 0;
			s.apuFaultDetail = 0;
			return;
		}
		const t = s.transfer;
		const index = (addr - IO_APU_MUSIC_TIME) >>> 2;
		switch (index) {
			case 0: s.music.time = word; return;
			case 1: s.music.dest = word; return;
			case 2: pushRecord(s, s.music, s.musicWords, 256, word); break;
			case 3: s.live.time = word; return;
			case 4: s.live.dest = word; return;
			case 5: pushRecord(s, s.live, s.liveWords, 32, word); break;
			case 9: r[9] = (r[9] & ~word) | s.raised; break;
			case 10: r[10] = word; break;
			case 12: r[12] = word; s.alarmArmed = 1; break;
			case 15: r[15] = (r[15] & ~word) | s.newEnd; break;
			case 16: r[16] = (r[16] & ~word) | s.newMark; break;
			case 23: if (word & 1) s.music.purge = s.music.count; break;
			case 24: if (word & 1) s.live.purge = s.live.count; break;
			case 33:
				if (word & 1) {
					this.resetState();
					updateRequests(this.dma, t);
				}
				break;
			case 11: case 17: case 27: case 32: case 50:
				r[index] = word;
				return;
			case 51:
				r[51] = word;
				if (((signals & MAPPED_BUS_MASTER_DMA) ? t.mode === 2 || t.mode === 4 : t.mode === 1) && writeCapacity(t)) {
					t.fifo[(t.head + t.count) % 48] = word;
					++t.count;
					updateRequests(this.dma, t);
				}
				return;
			case 52:
				r[52] = word;
				startTransfer(s, word & 7);
				updateRequests(this.dma, t);
				break;
			default: return;
		}
		this.updateIrq();
		this.schedule(now);
	}

	private ready(signals: number): boolean {
		if (signals & MAPPED_BUS_MASTER_DMA) return true;
		this.synchronize(this.scheduler.currentNowCycles());
		const t = this.state.transfer;
		return !this.dma.ownsEndpoint(DmaEndpoint.ApuRead) && !this.dma.ownsEndpoint(DmaEndpoint.ApuWrite)
			&& (t.mode !== 1 || t.remaining + t.reserved === t.count || writeCapacity(t) !== 0);
	}

	private edge(frames: number): number {
		const s = this.state;
		const r = s.registers;
		s.raised = 0;
		s.newEnd = s.ended;
		s.newMark = s.marked;
		publishQueue(s, s.music, 255, r[11] & 65535, 4);
		publishQueue(s, s.live, 31, r[11] >>> 16, 8);
		const t = s.transfer;
		if (t.reserved) {
			publishTransfer(s);
			updateRequests(this.dma, t);
			if (!t.mode || (t.mode === 1 && writeCapacity(t))) this.cpu.resumeMemoryWrite(IO_APU_TRANSFER_DATA);
		}
		this.audioOutput.publish(s);
		if (s.alarmArmed && toSignedWord(r[12] - s.sampleSequence) <= 0) {
			s.raised |= 16;
			s.alarmArmed = 0;
		}
		r[9] |= s.raised;
		if (s.raised || s.ended || s.marked) this.updateIrq();
		if (t.mode) reserveTransfer(s);
		const count = this.audioOutput.render(s, this.memory, frames);
		s.sampleSequence += count;
		return count;
	}

	private synchronize(now: number): void {
		if (now <= this.lastCycle) return;
		const cycles = now - this.lastCycle;
		this.lastCycle = now;
		if (this.held) return;
		const s = this.state;
		accrueBudgetUnits(this.budget, this.cpuHz, APU_SAMPLE_RATE_HZ, s.sampleCarry, cycles);
		s.sampleCarry = this.budget.carry;
		for (let left = this.budget.wholeUnits; left > 0;) left -= this.edge(left);
		if (!this.budget.wholeUnits || s.sampleCarry >= APU_SAMPLE_RATE_HZ) {
			s.raised = 0;
			s.newEnd = 0;
			s.newMark = 0;
		}
	}

	private schedule(now: number): void {
		if (this.held) return;
		const s = this.state;
		const r = s.registers;
		let frames = 3072;
		if (s.alarmArmed && (r[10] & 16)) {
			frames = Math.min(frames, 1 + (toSignedWord(r[12] - s.sampleSequence)));
		}
		if (s.transfer.mode) frames = 1;
		else if (r[10] & 79) {
			// Publish pending edges immediately. Otherwise the mixer already knows
			// how far it can run before the next possible IRQ or command.
			if (s.ended || s.marked || s.late || s.music.taken || s.live.taken || s.music.purge || s.live.purge) frames = 1;
			else if ((s.active & ~s.paused) || s.music.count || s.live.count) frames = this.audioOutput.steadyFrames(s, frames);
		}
		const deadline = now + cyclesUntilBudgetUnits(this.cpuHz, APU_SAMPLE_RATE_HZ, s.sampleCarry, Math.max(1, frames));
		this.scheduler.scheduleDeviceService(DEVICE_SERVICE_APU, deadline);
	}

	public onService(now: number): void {
		this.synchronize(now);
		this.schedule(now);
	}

	public setVoiceClockHeld(held: boolean, now: number): void {
		if (this.held === held) return;
		this.synchronize(now);
		this.held = held;
		if (held) {
			this.audioOutput.outputRing.clear();
			this.scheduler.cancelDeviceService(DEVICE_SERVICE_APU);
		} else this.schedule(now);
	}

	public setTiming(cpuHz: number, now: number): void {
		this.synchronize(now);
		this.cpuHz = cpuHz;
		this.schedule(now);
	}

	public dispose(): void {
		this.scheduler.cancelDeviceService(DEVICE_SERVICE_APU);
		this.audioOutput.outputRing.clear();
		this.dma.setEndpointRequests(DmaEndpoint.ApuWrite, 0, DmaEndpoint.ApuRead, 0);
		this.irq.setUserLevel(IRQ_APU, false);
	}
}

#include "machine/devices/audio/controller.h"
#include "common/memory_image.h"
#include "machine/devices/audio/sample_transfer.h"
#include "machine/cpu/cpu.h"
#include "machine/devices/irq/controller.h"
#include "machine/scheduler/device.h"

namespace bmsx {

AudioController::AudioController(Memory& mem, CPU& processor, ApuOutputMixer& output,
	DmaController& transfers, IrqController& interrupts, DeviceScheduler& clock)
	: memory(mem), cpu(processor), audioOutput(output), dma(transfers), irq(interrupts), scheduler(clock) {
	state.sampleRam.resize(APU_SAMPLE_RAM_BYTES);
	state.effects.registers[0] = 0x40004000;
	for (u32 addr = IO_APU_MUSIC_TIME; addr <= IO_APU_SAMPLE_SEQUENCE; addr += 4) {
		memory.mapIoRead(addr, this, readThunk);
		memory.mapIoWrite(addr, this, writeThunk, IoWriteStorage::Device);
	}
	memory.mapIoRead(IO_APU_FAULT_CODE, this, readThunk);
	memory.mapIoRead(IO_APU_FAULT_DETAIL, this, readThunk);
	memory.mapIoWrite(IO_APU_FAULT_ACK, this, writeThunk, IoWriteStorage::Device);
	memory.mapIoWriteReady(IO_APU_TRANSFER_DATA, readyThunk);
}

u32 AudioController::readThunk(void* context, u32 addr, MappedBusSignals signals) {
	return static_cast<AudioController*>(context)->read(addr, signals);
}

void AudioController::writeThunk(void* context, u32 addr, u32 word, MappedBusSignals signals) {
	static_cast<AudioController*>(context)->write(addr, word, signals);
}

bool AudioController::readyThunk(void* context, u32, MappedBusSignals signals) {
	return static_cast<AudioController*>(context)->ready(signals);
}

void AudioController::reset() {
	dispose();
	resetState();
	std::fill(state.sampleRam.begin(), state.sampleRam.end(), 0);
	lastCycle = scheduler.currentNowCycles();
}

// The RESET register: all the chip holds but its sample RAM.
void AudioController::resetState() {
	static_cast<AudioDeviceState&>(state) = {};
	state.effects.registers[0] = 0x40004000;
}

void AudioController::captureState(AudioControllerState& storage) {
	synchronize(scheduler.currentNowCycles());
	static_cast<AudioDeviceState&>(storage) = state;
	captureMemoryImage(storage.sampleRam, state.sampleRam.data(), state.sampleRam.size());
}

void AudioController::restoreState(const AudioControllerState& saved, i64 now) {
	static_cast<AudioDeviceState&>(state) = saved;
	copyMemoryImage(state.sampleRam.data(), saved.sampleRam.data(), state.sampleRam.size());
	lastCycle = now;
	audioOutput.outputRing.clear();
	audioOutput.rebind(state, memory);
	updateRequests(dma, state.transfer);
	updateIrq();
	schedule(now);
}

ApuOutputRing& AudioController::synchronizeOutput() {
	synchronize(scheduler.currentNowCycles());
	return audioOutput.outputRing;
}

u32 AudioController::pending() {
	const auto& r = state.registers;
	return r[9] | (r[15] ? 1 : 0) | (r[16] ? 2 : 0);
}

void AudioController::updateIrq() {
	irq.setUserLevel(IRQ_APU, (pending() & state.registers[10]) != 0);
}

u32 AudioController::read(u32 addr, u32 signals) {
	synchronize(scheduler.currentNowCycles());
	auto& s = state;
	auto& r = s.registers;
	if (addr == IO_APU_FAULT_CODE) return s.apuFaultCode;
	if (addr == IO_APU_FAULT_DETAIL) return s.apuFaultDetail;
	const auto index = (addr - IO_APU_MUSIC_TIME) >> 2;
	const auto& v = s.voices[r[17] & 31];
	auto& t = s.transfer;
	switch (index) {
		case 0: return s.music.time;
		case 1: return s.music.dest;
		case 3: return s.live.time;
		case 4: return s.live.dest;
		case 6: return s.music.count | ((256 - s.music.count) << 16);
		case 7: return s.live.count | ((32 - s.live.count) << 16);
		case 8:
			return (s.apuFaultCode ? 1 : 0) | 2 | (t.mode ? 4 : 0)
				| (t.mode != 1 && writeCapacity(t) ? 8 : 0)
				| (t.mode == 3 && t.count && !t.stop ? 16 : 0)
				| (s.music.count == 256 ? 32 : 0) | (s.live.count == 32 ? 64 : 0)
				| (!s.music.count ? 128 : 0) | (!s.live.count ? 256 : 0);
		case 9: return pending();
		case 18: return v.publishedPos;
		case 19: return v.publishedEnv;
		case 20: return v.publishedStep;
		case 21: return v.endTag;
		case 22: return v.endTime;
		case 28: return t.remaining;
		case 30: return t.count;
		case 31: return v.publishedFrac;
		case 51:
			if ((signals & MAPPED_BUS_MASTER_DMA) && t.mode == 3) {
				r[51] = t.fifo[t.head];
				t.head = (t.head + 1) % 48;
				--t.count;
				finishTransfer(s);
				updateRequests(dma, t);
				updateIrq();
			}
			return r[51];
		case 55: return s.musicWords[s.music.head * 3];
		case 56: return u32(s.sampleSequence);
		default: return r[index];
	}
}

void AudioController::write(u32 addr, u32 word, u32 signals) {
	const auto now = scheduler.currentNowCycles();
	synchronize(now);
	auto& s = state;
	auto& r = s.registers;
	if (addr == IO_APU_FAULT_ACK) {
		s.apuFaultCode = 0;
		s.apuFaultDetail = 0;
		return;
	}
	auto& t = s.transfer;
	const auto index = (addr - IO_APU_MUSIC_TIME) >> 2;
	switch (index) {
		case 0: s.music.time = word; return;
		case 1: s.music.dest = word; return;
		case 2: pushRecord(s, s.music, s.musicWords.data(), 256, word); break;
		case 3: s.live.time = word; return;
		case 4: s.live.dest = word; return;
		case 5: pushRecord(s, s.live, s.liveWords.data(), 32, word); break;
		case 9: r[9] = (r[9] & ~word) | s.raised; break;
		case 10: r[10] = word; break;
		case 12: r[12] = word; s.alarmArmed = 1; break;
		case 15: r[15] = (r[15] & ~word) | s.newEnd; break;
		case 16: r[16] = (r[16] & ~word) | s.newMark; break;
		case 23: if (word & 1) s.music.purge = s.music.count; break;
		case 24: if (word & 1) s.live.purge = s.live.count; break;
		case 33:
			if (word & 1) {
				resetState();
				updateRequests(dma, t);
			}
			break;
		case 11: case 17: case 27: case 32: case 50:
			r[index] = word;
			return;
		case 51:
			r[51] = word;
			if (((signals & MAPPED_BUS_MASTER_DMA) ? t.mode == 2 || t.mode == 4 : t.mode == 1) && writeCapacity(t)) {
				t.fifo[(t.head + t.count) % 48] = word;
				++t.count;
				updateRequests(dma, t);
			}
			return;
		case 52:
			r[52] = word;
			startTransfer(s, word & 7);
			updateRequests(dma, t);
			break;
		default: return;
	}
	updateIrq();
	schedule(now);
}

bool AudioController::ready(u32 signals) {
	if (signals & MAPPED_BUS_MASTER_DMA) return true;
	synchronize(scheduler.currentNowCycles());
	const auto& t = state.transfer;
	return !dma.ownsEndpoint(DmaEndpoint::ApuRead) && !dma.ownsEndpoint(DmaEndpoint::ApuWrite)
		&& (t.mode != 1 || t.remaining + t.reserved == t.count || writeCapacity(t) != 0);
}

u32 AudioController::edge(i64 frames) {
	auto& s = state;
	auto& r = s.registers;
	s.raised = 0;
	s.newEnd = s.ended;
	s.newMark = s.marked;
	publishQueue(s, s.music, 255, r[11] & 65535, 4);
	publishQueue(s, s.live, 31, r[11] >> 16, 8);
	auto& t = s.transfer;
	if (t.reserved) {
#if defined(BMSX_DIAGNOSTIC_APU)
		transferWords += t.reserved;
		DiagnosticAudioBlock timer(transferNs);
#endif
		publishTransfer(s);
		updateRequests(dma, t);
		if (!t.mode || (t.mode == 1 && writeCapacity(t))) cpu.resumeMemoryWrite(IO_APU_TRANSFER_DATA);
	}
	audioOutput.publish(s);
	if (s.alarmArmed && toSignedWord(r[12] - u32(s.sampleSequence)) <= 0) {
		s.raised |= 16;
		s.alarmArmed = 0;
	}
	r[9] |= s.raised;
	if (s.raised || s.ended || s.marked) updateIrq();
	if (t.mode) reserveTransfer(s);
	const auto count = audioOutput.render(s, memory, frames);
	s.sampleSequence += count;
	return count;
}

void AudioController::synchronize(i64 now) {
	if (now <= lastCycle) return;
	const auto cycles = now - lastCycle;
	lastCycle = now;
	if (held) return;
	auto& s = state;
	accrueBudgetUnits(budget, cpuHz, APU_SAMPLE_RATE_HZ, s.sampleCarry, cycles);
	s.sampleCarry = budget.carry;
#if defined(BMSX_DIAGNOSTIC_APU)
	if (!budget.wholeUnits) {
		s.raised = s.newEnd = s.newMark = 0;
		return;
	}
	DiagnosticAudioBlock timer(audioOutput.timing.renderNs);
#endif
	for (i64 left = budget.wholeUnits; left > 0;) left -= edge(left);
	if (!budget.wholeUnits || s.sampleCarry >= APU_SAMPLE_RATE_HZ) {
		s.raised = 0;
		s.newEnd = 0;
		s.newMark = 0;
	}
}

void AudioController::schedule(i64 now) {
	if (held) return;
	const auto& s = state;
	const auto& r = s.registers;
	i64 frames = 3072;
	if (s.alarmArmed && (r[10] & 16)) {
		frames = std::min<i64>(frames, 1 + i64(toSignedWord(r[12] - u32(s.sampleSequence))));
	}
	if (s.transfer.mode) frames = 1;
	else if (r[10] & 79) {
		// Publish pending edges immediately. Otherwise the mixer already knows
		// how far it can run before the next possible IRQ or command.
		if (s.ended || s.marked || s.late || s.music.taken || s.live.taken || s.music.purge || s.live.purge) frames = 1;
		else if ((s.active & ~s.paused) || s.music.count || s.live.count) frames = audioOutput.steadyFrames(s, frames);
	}
	const auto deadline = now + cyclesUntilBudgetUnits(cpuHz, APU_SAMPLE_RATE_HZ, s.sampleCarry, std::max<i64>(1, frames));
	scheduler.scheduleDeviceService(DEVICE_SERVICE_APU, deadline);
}

void AudioController::onService(i64 now) {
	synchronize(now);
	schedule(now);
}

void AudioController::setVoiceClockHeld(bool held, i64 now) {
	if (this->held == held) return;
	synchronize(now);
	this->held = held;
	if (held) {
		audioOutput.outputRing.clear();
		scheduler.cancelDeviceService(DEVICE_SERVICE_APU);
	} else schedule(now);
}

void AudioController::setTiming(i64 cpuHz, i64 now) {
	synchronize(now);
	this->cpuHz = cpuHz;
	schedule(now);
}

void AudioController::dispose() {
	scheduler.cancelDeviceService(DEVICE_SERVICE_APU);
	audioOutput.outputRing.clear();
	dma.setEndpointRequests(DmaEndpoint::ApuWrite, 0, DmaEndpoint::ApuRead, 0);
	irq.setUserLevel(IRQ_APU, false);
}

} // namespace bmsx

import type { CPU } from '../../machine/ts/machine/cpu/cpu';
import type { Thread } from '../../machine/ts/machine/cpu/frames/thread';
import { FrameCursor } from '../../machine/ts/machine/cpu/frames/thread_record';
import { ValueSlots } from '../../machine/ts/machine/cpu/values/value_slots';

/** A frame of a thread by index, read from its stack: the host keeps a view of the running frame
 * only. The registers are bound to the stack where it lies now. */
export function frameOnStack(cpu: CPU, thread: Thread, index: number): { stackBase: number; registers: ValueSlots } {
	const frame = new FrameCursor(cpu.memory).toFrame(thread.address, index, thread.frameDepth);
	const registers = new ValueSlots(0);
	registers.rebind(thread.stackRegisters, frame.base, frame.end - frame.base);
	return { stackBase: frame.base, registers };
}

import type { CPU } from '../../machine/ts/machine/cpu/cpu';
import { PROTECTED_CALL_BYTES } from '../../machine/ts/machine/cpu/frames/call_state';
import { THREAD_HEAP_BYTES, THREAD_STACK_SLOT_BYTES, ThreadLayout } from '../../machine/ts/machine/cpu/frames/thread_record';

/** The guest budget charges the Thread record and capacities, not allocator overhead. */
export function logicalThreadBytes(cpu: CPU, address = cpu.rootThread.address): number {
	const layout = new ThreadLayout();
	cpu.gc.threads.readLayout(address, layout);
	return THREAD_HEAP_BYTES + layout.capacity * THREAD_STACK_SLOT_BYTES
		+ layout.continuations * PROTECTED_CALL_BYTES;
}

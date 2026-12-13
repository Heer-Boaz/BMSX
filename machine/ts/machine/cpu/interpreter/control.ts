import {
	cop0FieldImplemented, COP0_BAD_ADDRESS, COP0_CAUSE, COP0_EPC, COP0_EXEC, COP0_LUA_FAULT_REASON, COP0_STATUS,
	CPU_CAUSE_CODE_COPROCESSOR_UNUSABLE,
} from '../../../spec/blua32/cop0';
import type { CPU } from '../cpu';
import type { CallFrame } from '../frames/call_state';
import { wordOperand } from '../values/value_arithmetic';

export function executeControlRead(cpu: CPU, frame: CallFrame, a: number, field: number): void {
	if (cpu.isUserMode()) {
		cpu.enterSynchronousException(frame, CPU_CAUSE_CODE_COPROCESSOR_UNUSABLE);
		return;
	}
	if (!cop0FieldImplemented(field)) { cpu.hardHalt(); return; }
	const value = field === COP0_EXEC ? 0 : cpu.cop0Words[field];
	frame.registers.setInteger(a, value);
}

export function executeControlWrite(cpu: CPU, frame: CallFrame, a: number, field: number): void {
	if (cpu.isUserMode()) {
		cpu.enterSynchronousException(frame, CPU_CAUSE_CODE_COPROCESSOR_UNUSABLE);
		return;
	}
	const value = wordOperand(frame.registers.get(a));
	switch (field) {
		case COP0_STATUS: cpu.cop0Words[COP0_STATUS] = value; return;
		case COP0_EPC: cpu.cop0Words[COP0_EPC] = value; return;
		case COP0_EXEC: cpu.executeFunctionAddress(value); return;
		case COP0_BAD_ADDRESS:
		case COP0_LUA_FAULT_REASON:
		case COP0_CAUSE:
			return;
		default: cpu.hardHalt(); return;
	}
}

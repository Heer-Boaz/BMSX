import { OpCode } from '../../spec/blua32/opcode';
import { COP0_EPC, COP0_EDOMAIN, COP0_EBASIS, COP0_ECAPACITY, COP0_EVENT_CYCLES, COP0_RAM_END, COP0_STATUS, CPU_STATUS_USER_MODE_CURRENT, cop0FieldImplemented, cop0ReadAsZero } from '../../spec/blua32/cop0';
import type { DecodedInstructionPage } from './execution_image';
import type { JavaScriptRegisterCache } from './compiled_block_registers';

export function compiledControlSupports(op: number): op is OpCode.MFC0 | OpCode.MTC0 {
	return op === OpCode.MFC0 || op === OpCode.MTC0;
}

export function emitControl(op: OpCode.MFC0 | OpCode.MTC0, page: DecodedInstructionPage, word: number,
	r: JavaScriptRegisterCache, exit: number | null, guardPrivilege: boolean): string {
	const field = page.b[word], fault = exit === null ? '' : r.exit(exit);
	if (op === OpCode.MFC0 && field === COP0_EVENT_CYCLES) return fault;
	const mode = guardPrivilege ? `if((cp[${COP0_STATUS}]&${CPU_STATUS_USER_MODE_CURRENT})!==0) ${fault}` : '';
	if (op === OpCode.MFC0) return mode + (cop0FieldImplemented(field)
		? r.writeInteger(page.a[word], field === COP0_RAM_END
			? 'h.ramBusEnd()' : cop0ReadAsZero(field) ? '0' : `cp[${field}]`) : fault);
	if (!cop0FieldImplemented(field)) return mode + fault;
	return field === COP0_EPC || field === COP0_EDOMAIN || (field >= COP0_EBASIS && field <= COP0_ECAPACITY) ? mode + `cp[${field}]=${r.wordOperand(page.a[word])};` : mode;
}

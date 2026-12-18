import { INSTRUCTION_BYTES } from '../../../machine/ts/spec/blua32/instruction_format';
import { LUA_BOOT_PRIMITIVES } from '../../../machine/ts/spec/blua32/builtin';
import { createTestRuntime } from '../../../tests/helpers/runtime_sources';
import { linkRawTestSystemBlua32, writeAD, writeAJ } from '../../../tests/helpers/blua32';

import { Bc } from '../../../machine/ts/spec/blua32/bytecode';
export function createFrameRuntime() {
	const code = new Uint8Array(3 * INSTRUCTION_BYTES);
	writeAD(code, 0, Bc.HALT, 0, 0);
	writeAJ(code, 1, Bc.JMP, 0, -2);
	writeAD(code, 2, Bc.RFE, 0, 0);
	const system = linkRawTestSystemBlua32({
		text: code,
		functions: [{ firstWord: 0, wordCount: 2 }, { firstWord: 2, wordCount: 1 }],
		systemGlobalNames: LUA_BOOT_PRIMITIVES.map(primitive => primitive.name),
		startupFunctionIndex: 0, irqFunctionIndex: 1, exceptionFunctionIndex: 1,
	});
	const runtime = createTestRuntime(system.romBytes);
	runtime.boot();
	return runtime;
}

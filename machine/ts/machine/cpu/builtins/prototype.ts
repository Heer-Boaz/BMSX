import { Bc } from '../../../spec/blua32/bytecode';
import {
	BLUA32_KGC_SIZE, BLUA32_PROTO_FLAGS_OFFSET, BLUA32_PROTO_FRAMESIZE_OFFSET, BLUA32_PROTO_GCLIST_OFFSET, BLUA32_PROTO_K_OFFSET,
	BLUA32_PROTO_NUMPARAMS_OFFSET, BLUA32_PROTO_SIZE, BLUA32_PROTO_SIZEBC_OFFSET, BLUA32_PROTO_SIZEKGC_OFFSET,
	BLUA32_PROTO_SIZEKN_OFFSET, BLUA32_PROTO_SIZEPT_OFFSET, BLUA32_PROTO_SIZEUV_OFFSET, BLUA32_PROTO_UV_OFFSET, BLUA32_PROTO_VARARG,
	BLUA32_UV_SIZE, blua32ProtoLayout,
} from '../../../spec/blua32/image_format';
import { instructionA, instructionOp } from '../../../spec/blua32/instruction_format';
import { ValueTag, valueFromTag, valuePayload, valueTag, type Value } from '../../../spec/blua32/value';
import { RAM_RECORD_WORD_MASK } from '../../../spec/bmsx/memory_map';
import type { CPU } from '../cpu';
import * as Closure from '../frames/closure';
import * as Upvalue from '../frames/upvalue';
import { GC_RECORD_LINK } from '../heap/gc_object';
import { valueClosure } from '../values/value';
import type { BuiltinArgsView, BuiltinResults } from './builtin_values';

// lj_parse.c fs_finish: a prototype is one heap object holding its header, bytecode, constants
// and upvalue list, in the layout of a ROM prototype. `description` is the BIOS compiler's
// { words, kgc, kn, uv, numparams }: kgc holds strings and child descriptions. Children are
// built first and stay local roots until this prototype names them.
function buildPrototype(cpu: CPU, description: Value): number {
	const tables = cpu.gc.tables, memory = cpu.memory, source = valuePayload(description);
	const words = valuePayload(tables.getInteger(source, 1)), kgc = valuePayload(tables.getInteger(source, 2));
	const kn = valuePayload(tables.getInteger(source, 3)), uv = valuePayload(tables.getInteger(source, 4));
	const sizebc = tables.length(words), sizekgc = tables.length(kgc), sizekn = tables.length(kn), sizeuv = tables.length(uv);
	const firstChild = cpu.localRoots.length;
	for (let index = 0; index < sizekgc; ++index) {
		const constant = tables.getInteger(kgc, index + 1);
		if (valueTag(constant) === ValueTag.Table) cpu.localRoots.push(valueFromTag(ValueTag.Proto, buildPrototype(cpu, constant)));
	}
	const layout = blua32ProtoLayout(sizebc, sizekgc, sizekn, sizeuv);
	const address = cpu.luaHeap.allocateRecord(layout.sizept, true, 0, 0);
	const offset = address & RAM_RECORD_WORD_MASK;
	const bytes = memory.ramData(), ram = memory.ramWords, proto = offset >>> 2;
	const header = valuePayload(tables.getInteger(words, 1));
	ram[proto] = ValueTag.Proto | (cpu.gc.white() << 8);
	ram[proto + (GC_RECORD_LINK >>> 2)] = 0;
	ram[proto + (BLUA32_PROTO_NUMPARAMS_OFFSET >>> 2)] = 0;
	bytes[offset + BLUA32_PROTO_NUMPARAMS_OFFSET] = valuePayload(tables.getInteger(source, 5));
	bytes[offset + BLUA32_PROTO_FRAMESIZE_OFFSET] = instructionA(header);
	ram[proto + (BLUA32_PROTO_SIZEBC_OFFSET >>> 2)] = sizebc;
	ram[proto + (BLUA32_PROTO_GCLIST_OFFSET >>> 2)] = 0;
	ram[proto + (BLUA32_PROTO_K_OFFSET >>> 2)] = address + layout.k;
	ram[proto + (BLUA32_PROTO_UV_OFFSET >>> 2)] = address + layout.uv;
	ram[proto + (BLUA32_PROTO_SIZEKGC_OFFSET >>> 2)] = sizekgc;
	ram[proto + (BLUA32_PROTO_SIZEKN_OFFSET >>> 2)] = sizekn;
	ram[proto + (BLUA32_PROTO_SIZEPT_OFFSET >>> 2)] = layout.sizept;
	ram[proto + (BLUA32_PROTO_SIZEUV_OFFSET >>> 2)] = 0;
	bytes[offset + BLUA32_PROTO_SIZEUV_OFFSET] = sizeuv;
	bytes[offset + BLUA32_PROTO_FLAGS_OFFSET] = instructionOp(header) === Bc.FUNCV ? BLUA32_PROTO_VARARG : 0;
	for (let index = 0; index < sizebc; ++index) ram[proto + (BLUA32_PROTO_SIZE >>> 2) + index] = valuePayload(tables.getInteger(words, index + 1));
	const k = proto + (layout.k >>> 2);
	for (let index = 0, child = firstChild; index < sizekgc; ++index) {
		const constant = tables.getInteger(kgc, index + 1);
		ram[k - (BLUA32_KGC_SIZE >>> 2) * (index + 1)] = valuePayload(valueTag(constant) === ValueTag.Table ? cpu.localRoots[child++] : constant);
	}
	for (let index = 0; index < sizekn; ++index) {
		const number = tables.getInteger(kn, index + 1);
		ram[k + 2 * index] = valuePayload(number); ram[k + 2 * index + 1] = valueTag(number);
	}
	for (let index = 0; index < sizeuv; ++index) {
		const word = valuePayload(tables.getInteger(uv, index + 1)), at = offset + layout.uv + BLUA32_UV_SIZE * index;
		bytes[at] = word; bytes[at + 1] = word >>> 8;
	}
	cpu.localRoots.length = firstChild;
	memory.invalidateRamWrite(offset, layout.sizept);
	cpu.gc.publishObject(address);
	return address;
}

// __bmsx_closure(description, upvalues): lua_load. Builds the prototypes and returns the root
// function, its upvalues closed over `upvalues` in order (lua_load sets _ENV the same way).
export function runBuiltinClosure(cpu: CPU, args: BuiltinArgsView, out: BuiltinResults): void {
	const roots = cpu.acquireLocalRoots();
	try {
		const tables = cpu.gc.tables;
		const proto = valueFromTag(ValueTag.Proto, buildPrototype(cpu, args.registers.get(args.base)));
		cpu.localRoots.push(proto);
		const upvalues = args.registers.getPayload(args.base + 1), count = tables.length(upvalues);
		const closure = cpu.allocateClosure(valuePayload(proto) + BLUA32_PROTO_SIZE, count, proto);
		const fn = valueClosure(closure);
		cpu.localRoots.push(fn);
		for (let index = 0; index < count; ++index) {
			const value = tables.getInteger(upvalues, index + 1);
			Closure.setCaptureAddress(cpu.memory, closure, index, Upvalue.closed(cpu.gc, valueTag(value), valuePayload(value), fn));
		}
		out.push(fn);
	} finally { cpu.releaseLocalRoots(roots); }
}

import { IO_SLOT_COUNT } from '../../spec/bmsx/io';
import { CART_ROM_BASE, CART_ROM_SIZE, CPU_EXCEPTION_VALUE_ADDRESS, CPU_FIXED_VALUE_END, IO_WORD_SIZE, RAM_BASE, SYSTEM_ROM_SIZE } from '../../spec/bmsx/memory_map';
import { MEMORY_ACCESS_KIND_ALIGNMENT_MASKS, MEMORY_ACCESS_KIND_BYTE_SIZES, type ScalarMemoryAccessKind } from '../../spec/blua32/memory_access_kind';
import { OpCode } from '../../spec/blua32/opcode';
import { MAPPED_PAGE_BYTE_SHIFT } from '../memory/mapped_page';
import type { DecodedInstructionPage } from './execution_image';
import type { Memory } from '../memory/memory';
import type { JavaScriptRegisterCache } from './compiled_block_registers';

const viewMethods = ['Uint32', 'Uint8', 'Uint16', 'Uint32'] as const;
/** The entire counted span must be unwatched CPU data RAM. */
export function emitWordStores(page: DecodedInstructionPage, word: number, address: string, exit: string,
	registers: JavaScriptRegisterCache): string {
	const count = page.c[word], source = page.a[word];
	if (count === 0) return `{const a=${address}; if((a&3)!==0) ${exit}}`;
	return `{const a=${address},o=(a-${RAM_BASE})>>>0;
if((a&3)!==0||o<${IO_SLOT_COUNT * IO_WORD_SIZE}||o+${count * 4}>m.byteLength||(o<${CPU_FIXED_VALUE_END - RAM_BASE}&&o+${count * 4}>${CPU_EXCEPTION_VALUE_ADDRESS - RAM_BASE})) ${exit}
const end=(o+${count * 4 - 4})>>>${MAPPED_PAGE_BYTE_SHIFT};
for(let p=o>>>${MAPPED_PAGE_BYTE_SHIFT};p<=end;++p) if(g[p]!==0) ${exit}
${registers.publishRange(source, source + count)}
B-=${count};
for(let i=0;i<${count};++i)m.setUint32(o+i*4,r.readWord(${source}+i),true);}`;
}

/** Pairs are eight-byte aligned, so both lanes are on the same mapped page. */
export function emitPairAccess(op: OpCode, slot: number, address: string, exit: string, registers: JavaScriptRegisterCache): string {
	const load = op === OpCode.LOAD_PAIR;
	const watch = load ? '' : `||g[o>>>${MAPPED_PAGE_BYTE_SHIFT}]!==0`;
	const transfer = load
		? registers.writeWord(slot, 'm.getUint32(o,true)') + registers.writeWord(slot + 1, 'm.getUint32(o+4,true)')
		: `m.setUint32(o,${registers.wordOperand(slot)},true);m.setUint32(o+4,${registers.wordOperand(slot + 1)},true);`;
	return `{const a=${address},o=(a-${RAM_BASE})>>>0;
if((a&7)!==0||o<${IO_SLOT_COUNT * IO_WORD_SIZE}||o+8>m.byteLength||(o<${CPU_FIXED_VALUE_END - RAM_BASE}&&o+8>${CPU_EXCEPTION_VALUE_ADDRESS - RAM_BASE})${watch}) ${exit}
${transfer}}`;
}

function emitRomStorageRead(storage: string, read: string, width: number, exit: string): string {
	return `const d=${storage}.view; if(o+${width}>d.byteLength) ${exit} ${read}`;
}

/** Backed RAM/ROM stay in generated code; bus-visible accesses exit before acting. */
export function emitMemoryAccess(page: DecodedInstructionPage, word: number, address: string, exit: string,
	memory: Memory, registers: JavaScriptRegisterCache): string {
	const load = page.ops[word] === OpCode.LOAD_MEM || page.ops[word] === OpCode.LOAD_MEM_D;
	const kind = page.c[word] as ScalarMemoryAccessKind;
	const width = MEMORY_ACCESS_KIND_BYTE_SIZES[kind], a = page.a[word];
	const endian = width === 1 ? '' : ',true';
	const alignment = MEMORY_ACCESS_KIND_ALIGNMENT_MASKS[kind];
	if (load) {
		const read = `v=d.get${viewMethods[kind]}(o${endian});`;
		const slot0 = memory.cartridgeController.romStorage(0) === null ? exit : emitRomStorageRead('c0', read, width, exit);
		const slot1 = memory.cartridgeController.romStorage(1) === null ? exit : emitRomStorageRead('c1', read, width, exit);
		const result = registers.writeWord(a, 'v');
		return `{const a=${address}; let o=(a-${RAM_BASE})>>>0,v;
${alignment === 0 ? '' : `if((a&${alignment})!==0) ${exit}`}
if(o>=${IO_SLOT_COUNT * IO_WORD_SIZE}&&o+${width}<=m.byteLength){if((o<${CPU_FIXED_VALUE_END - RAM_BASE}&&o+${width}>${CPU_EXCEPTION_VALUE_ADDRESS - RAM_BASE})) ${exit} const d=m; ${read}}
else if(a<=${SYSTEM_ROM_SIZE - width}){o=a; ${emitRomStorageRead('s', read, width, exit)}}
else {o=(a-${CART_ROM_BASE})>>>0; if(o>${CART_ROM_SIZE - width}) ${exit}
if(c.selectedSlot()===0){${slot0}}else{${slot1}}}${result}}`;
	}
	const watches = `||g[o>>>${MAPPED_PAGE_BYTE_SHIFT}]!==0`;
	const guard = `{const a=${address}; const o=(a-${RAM_BASE})>>>0;
if(${alignment === 0 ? '' : `(a&${alignment})!==0||`}o<${IO_SLOT_COUNT * IO_WORD_SIZE}||o+${width}>m.byteLength||(o<${CPU_FIXED_VALUE_END - RAM_BASE}&&o+${width}>${CPU_EXCEPTION_VALUE_ADDRESS - RAM_BASE})${watches}) ${exit}`;
	return `${guard}m.set${viewMethods[kind]}(o,${registers.wordOperand(a)}${endian});}`;
}

// Scratch: compile one Lua program to a test system ROM (toolchain only).
import { readFileSync, writeFileSync } from 'node:fs';
import { compileLuaChunkToProgram, encodeCompiledProgramObject } from '../../toolchain/ts/lua/compiler';
import { parseLuaChunk } from '../../toolchain/ts/lua/analysis/parse';
import { linkSystemBlua32Image } from '../../toolchain/ts/rompack/blua32_linker';
import { buildBlua32Tail } from '../../toolchain/ts/rompack/blua32_tail';
import { writeCartRomHeader } from '../../toolchain/ts/rompack/header_encode';
import { CART_ROM_HEADER_SIZE } from '../../machine/ts/spec/bmsx/rom_package';
import { PSX_MACHINE_SPEC } from '../../machine/ts/spec/bmsx/model';

const PRELUDE = ['next', 'type', 'setmetatable', 'getmetatable', 'rawget', 'rawset', 'rawequal', 'select', 'error', 'pcall', 'xpcall']
	.map(name => `${name} = __bmsx_${name}`).join('\n');
const [sourcePath, outPath, level] = process.argv.slice(2);
const entry = `require('prelude')\n${readFileSync(sourcePath, 'utf8')}`;
const modules = [{ path: 'prelude', source: PRELUDE, chunk: parseLuaChunk(PRELUDE, 'prelude').chunk }];
const compiled = compileLuaChunkToProgram(parseLuaChunk(entry, 'program').chunk, modules, { entrySource: entry, optLevel: Number(level ?? 3) as 0, programDomain: 'system' });
const linked = linkSystemBlua32Image(encodeCompiledProgramObject(compiled), compiled.metadata, PSX_MACHINE_SPEC.ramBytes);
const OFFSET = 0x100;
const rom = new Uint8Array(OFFSET + linked.bytes.byteLength);
rom.set(linked.bytes, OFFSET);
writeCartRomHeader(rom, {
	headerSize: CART_ROM_HEADER_SIZE, manifestOffset: 0, manifestLength: 0, dataOffset: OFFSET, dataLength: linked.bytes.byteLength,
	blua32ImageOffset: OFFSET, blua32ImageByteCount: linked.bytes.byteLength,
	blua32StartupFunctionAddress: linked.startupFunctionAddress, blua32IrqFunctionAddress: linked.irqFunctionAddress,
	blua32ExceptionFunctionAddress: linked.exceptionFunctionAddress, blua32DiagnosticDirectoryOffset: 0,
});
writeFileSync(outPath, buildBlua32Tail({ id: 'system', index: { entries: [], projectRootPath: '', cart_manifest: null }, bytes: rom }, linked, null).bytes);

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { CART_ROM_BASE } from '../../machine/ts/spec/bmsx/memory_map';
import { IO_CART_SELECT } from '../../machine/ts/spec/bmsx/io';
import { PSX_MACHINE_SPEC } from '../../machine/ts/spec/bmsx/model';
import { ValueTag } from '../../machine/ts/spec/blua32/value_tag';
import { relocateBlua32ImageTypeReferences } from '../../machine/ts/rompack/blua32_type_relocation';
import { parseLuaChunk } from '../../toolchain/ts/lua/analysis/parse';
import { compileLuaChunkToProgram, encodeCompiledProgramObject } from '../../toolchain/ts/lua/compiler';
import { decodeBlua32Image } from '../../toolchain/ts/rompack/blua32_image';
import { readBlua32BiosImports } from '../../toolchain/ts/rompack/blua32_bios_imports';
import { linkCartBlua32Image } from '../../toolchain/ts/rompack/blua32_linker';
import { bootManagedTestSystem, linkManagedTestSystem, TEST_CART_TRANSFER_SOURCE } from '../helpers/managed_system';
import { cartridgeSlots } from '../helpers/cartridge';
import { writeTestBlua32Rom } from '../helpers/blua32';
import { runGuestToHalt } from '../helpers/cpu_execution';

const model = `module<const>
local gc<const> = require('kernel/gc_full')
struct private_vec x: i32 y: i32 end
record private_leaf count: i32 end
export record public_row position: private_vec leaf: private_leaf? end
export record unrelated unused: i32 end
local make<const> = function()
 local leaf<const> = private_leaf { count = 17 }
 local row<const> = public_row { position = private_vec { x = 3, y = 5 }, leaf = leaf }
 return box(row)
end
local measure<const> = function(value)
 local row: public_row = unbox<public_row>(value)
 gc.collect_full()
 return box(row.position.x + row.position.y + unbox<private_leaf>(box(row.leaf)).count)
end
return { make = make, measure = measure }
`;
const source = `module<entry>
import type { public_row } from 'model'
local model<const> = require('model')
record holder row: public_row end
bss result: u32[7]
local original: public_row = unbox<public_row>(model.make())
local copied: public_row = public_row { position = original.position, leaf = original.leaf }
copied.position.x = 11
local owner<const> = holder { row = copied }
result[0] = model.measure(box(owner.row))
result[1] = original.position.x
result[2] = copied.position.x
result[3] = blua32.payload(box(copied))
result[4] = blua32.payload(box(owner))
result[5] = blua32.tag(box(owner))
result[6] = blua32.tag(box(copied.leaf))
halt_until_irq
`;

for (const optLevel of [0, 3] as const) test(`O${optLevel}: source imports retain private schema closure across real System and cartridge execution`, () => {
	const system = linkManagedTestSystem(TEST_CART_TRANSFER_SOURCE, optLevel, [{ path: 'model', source: model }], [
		{ path: 'model', exportPathKey: 'make' }, { path: 'model', exportPathKey: 'measure' },
	]);
	const decoded = readBlua32BiosImports(writeTestBlua32Rom(system));
	assert.deepEqual(decoded.recordTypes, system.biosImports.recordTypes, 'actual ROM imports preserve public visibility and private dependencies');
	const build = (text: string) => {
		const chunk = parseLuaChunk(text, 'entry').chunk;
		const compiled = compileLuaChunkToProgram(chunk, [], { programDomain: 'cart', entrySource: text,
			entryOrigin: chunk.locations.range(chunk.span), optLevel, traceStatements: 'erase',
			biosFunctions: system.biosImports.functions, biosRecordTypes: system.biosImports.recordTypes.map(entry => entry.type) });
		const object = encodeCompiledProgramObject(compiled);
		return { object, metadata: compiled.metadata, linked: linkCartBlua32Image(system.biosImports, object, compiled.metadata,
			CART_ROM_BASE + 0x100, PSX_MACHINE_SPEC.ramBytes) };
	};
	const cart = build(source);
	assert.deepEqual(cart.object.sections.rodata.recordImports.map(type => type.name).sort(),
		['model.private_leaf', 'model.private_vec', 'model.public_row']);
	assert.deepEqual(cart.linked.layout.contractManifest.filter(entry => entry.kind === 4).map(entry => entry.name),
		['model.private_leaf', 'model.private_vec', 'model.public_row']);
	assert.throws(() => build("module<entry>\nimport type { private_leaf } from 'model'\nhalt_until_irq"), /No public type export/);
	assert.throws(() => build("module<entry>\nimport type { private_vec } from 'model'\nhalt_until_irq"), /No public type export/);
	const rowType = system.biosImports.recordTypes.find(entry => entry.type.name === 'model.public_row')!.address;
	const holderType = cart.linked.layout.types.find(type => type.name === 'entry.holder')!.address;
	const result = cart.linked.layout.header.bssAddress + cart.object.sections.bss.symbols.find(symbol => symbol.name === 'module:entry/bss:result')!.offset;
	const rom = writeTestBlua32Rom(cart.linked);
	for (const slot of [0, 1] as const) {
		const machine = bootManagedTestSystem(system, 'main', slot === 0 ? cartridgeSlots(rom) : cartridgeSlots(null, rom));
		machine.memory.writeMappedWord(IO_CART_SELECT, slot);
		runGuestToHalt(machine.cpu, 30_000_000);
		const words = Array.from({ length: 7 }, (_, index) => machine.memory.readMappedWord(result + index * 4));
		assert.deepEqual(words.slice(0, 3), [33, 3, 11], `socket ${slot}: inline copy and private leaf survive collection`);
		assert.deepEqual(words.slice(5), [ValueTag.Record, ValueTag.Record]);
		assert.equal(machine.memory.readMappedWord(words[3] + 8), rowType, 'constructor uses the System-owned nominal TypeId');
		assert.equal(machine.memory.readMappedWord(words[4] + 8), (holderType | (slot << 31)) >>> 0, 'local TypeId belongs to the mounted socket');
		const mounted = decodeBlua32Image(relocateBlua32ImageTypeReferences(cart.linked.bytes, cart.linked.layout.address, slot), cart.linked.layout.address);
		const relinked = linkCartBlua32Image(system.biosImports, cart.object,
			cart.metadata, cart.linked.layout.address, PSX_MACHINE_SPEC.ramBytes, { image: mounted, symbols: cart.linked.symbols });
		assert.deepEqual(relinked.layout.types.map(type => type.address), mounted.types.map(type => type.address), 'live relink preserves qualified descriptor identities');
	}
	const changed = build(source.replace('record holder row: public_row end', 'record holder row: public_row extra: i32 end')
		.replace('holder { row = copied }', 'holder { row = copied, extra = 1 }'));
	assert.throws(() => linkCartBlua32Image(system.biosImports, changed.object,
		changed.metadata, cart.linked.layout.address, PSX_MACHINE_SPEC.ramBytes,
		{ image: cart.linked.layout, symbols: cart.linked.symbols }), /record|metadata|descriptor|relocate/i,
		'changed live record layout requires restart');
});

import { Blua32DebugValueKind as DebugKind } from '../../../machine/ts/spec/blua32/debug_value';
import { ValueTag } from '../../../machine/ts/spec/blua32/value_tag';
import { Blua32TypeRefKind } from '../../../machine/ts/spec/blua32/type_format';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { decodeBlua32SymbolsImage, encodeBlua32SymbolsImage, type Blua32SymbolsImage } from '../../../toolchain/ts/rompack/blua32_symbols';
import { linkManagedTestSystem } from '../../helpers/managed_system';
import { nativeConformanceRunner } from '../../helpers/native_conformance.mjs';

const nativeRunner = nativeConformanceRunner('bmsx_symbols_conformance_runner');

const directory = mkdtempSync(join(tmpdir(), 'bmsx-symbols-'));
const source = `local seed = 3
local function factory(base)
  local offset = base
  return function(value)
    offset = offset + value
    return offset
  end
end
local increment<const> = function(value) return value + 1 end
local update = factory(seed)
return update(increment(seed))`;
function* symbolImages(): Generator<Blua32SymbolsImage> {
	let base: Blua32SymbolsImage;
	// Function binding uses the actual linked kernel. Process one graph at a
	// time instead of retaining every optimization level's firmware metadata.
	for (const level of [0, 1, 2, 3] as const) {
		const image = linkManagedTestSystem(source, level, [], [], 'fixture/symbols-é.lua').symbols;
		if (level === 3) base = image;
		yield image;
	}
	// Exercise the compact wire independently of optimizer choices: full word
	// patterns, long PC runs, gaps, equivalent chain entries and a BIOS boundary.
	const range = base!.metadata.debugRanges.find(value => value !== null)!;
	yield { ...base!, imageAddress: 0xf0000010, staticLayoutToken: { lo: 0xffffffff, hi: 0x80000000 },
		metadata: { ...base!.metadata,
			localSlotsByFunction: base!.metadata.localSlotsByFunction.map((slots, index) => index !== 0 ? slots : [{
				argumentIndex: -1, name: 'typed', isConst: false, registerIndex: 17, definition: range, scope: range, inlineCallSites: [], scalarType: Blua32TypeRefKind.U32,
				liveWordRanges: [{ start: 0, end: 6 }], valueLocations: [
					{ start: 0, end: 1, location: { kind: DebugKind.Scalar, registerIndex: 17, tag: ValueTag.Record, zeroIsNil: true } },
					{ start: 1, end: 2, location: { kind: DebugKind.Boolean, registerIndex: 17 } },
					{ start: 2, end: 3, location: { kind: DebugKind.Pair, registerIndex: 17, tagRegisterIndex: 18 } },
					{ start: 3, end: 4, location: { kind: DebugKind.Constant, tag: ValueTag.Float, word: 0x80000000 } },
					{ start: 4, end: 5, location: { kind: DebugKind.Unsigned, registerIndex: 19 } },
					{ start: 5, end: 6, location: { kind: DebugKind.UnsignedConstant, word: 0xffffffff } },
				],
			}]),
			lexicalDeclarations: base!.metadata.lexicalDeclarations.map((local, index) => index === 0 ? { ...local, scalarType: Blua32TypeRefKind.U32 } : local),
			debugRanges: [...new Array(1024).fill(range), null, { ...range, end: { ...range.end, column: range.end.column + 1 } }],
			debugInlineCallSiteChains: [[], []], debugInlineCallSiteChainIds: [...new Array(1024).fill(0), 0, 1],
			softwareFramesByFunction: base!.metadata.functionIds.map((_, index) => index === 0
				? { entry: true, calls: [{ startWordOffset: 1, wordOffset: 3, continuationWordOffset: 4,
					endWordOffset: 5, baseDelta: 12, targetFunctions: [], liveAfter: [0, 1], targetLiveWordRanges: [{ start: 1, end: 5 }],
					biosTarget: { path: 'kernel/table', exportPathKey: 'index', width: 2 } }], linkSlots: [], tailJumps: [] }
				: undefined),
		},
	};
	for (const path of process.argv.slice(2)) yield decodeBlua32SymbolsImage(readFileSync(path));
}
let index = 0;
for (const symbols of symbolImages()) {
	const encoded = encodeBlua32SymbolsImage(symbols);
	const expected = decodeBlua32SymbolsImage(encoded);
	const input = join(directory, `${index}.symbols`), output = join(directory, `${index}.native.symbols`);
	writeFileSync(input, encoded);
	const native = spawnSync(nativeRunner, [input, output], { encoding: 'utf8' });
	assert.equal(native.status, 0, native.stderr);
	const nativeBytes = readFileSync(output);
	assert.deepEqual(decodeBlua32SymbolsImage(nativeBytes), expected, `image ${index}; evidence ${directory}`);
	assert.deepEqual(new Uint8Array(nativeBytes), encoded, `canonical TS/C++ bytes for image ${index}; evidence ${directory}`);
	++index;
}
rmSync(directory, { recursive: true });
console.log(`SYMBOLS-PARITY:PASS (${index} complete symbol graphs, TS -> C++ -> TS)`);

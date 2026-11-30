import { readStockClosureBinding } from '../../toolchain/ts/firmware/stock_closure';
import { readStockGlobalValue } from '../../toolchain/ts/firmware/stock_global_bank';
import { asClosure } from '../helpers/native_heap/gc_heap';
import { nativeHeapReference } from '../helpers/native_heap/reference';
import { collectReferenceHeapBytes } from '../helpers/cpu_heap_reference';
import { compileHeapServiceSystem } from '../helpers/heap_service_system';
import { ValueTag, valuePayload } from '../../machine/ts/machine/cpu/value';
import { allocatedObjectRecords } from '../helpers/cpu_execution';
import { valueInteger, valueNil } from '../../machine/ts/machine/cpu/value';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { type CPU } from '../../machine/ts/machine/cpu/cpu';
import { INSTRUCTION_BYTES } from '../../machine/ts/spec/blua32/instruction_format';
import { MemoryAccessKind } from '../../machine/ts/spec/blua32/memory_access_kind';
import { OpCode } from '../../machine/ts/spec/blua32/opcode';
import { describeBlua32InstructionAtPc } from '../../toolchain/ts/rompack/disassembler';
import { createTestBlua32PairCpu, createTestSystemCpu, linkTestSystemBlua32 } from '../helpers/blua32';
import { compileCartlibProgram } from '../helpers/cartlib_cpu';
import { profileWarmGuestKernel } from '../helpers/guest_kernel';
import { WORLD_CPU_MODULES, WORLD_CPU_SETUP } from '../helpers/world_cpu';
import { materializeCpuCompletionValues, runCompletionClosure, runGuestToHalt } from '../helpers/cpu_test_harness';

// Reference workload design: Bevy's stress_tests/transform_hierarchy.rs separates
// update_leaves, update_shallow, wide trees and inactive rigs. Here the measured
// window excludes construction and varies affected width independently of the
// unrelated World population. These are guest machine cycles, not host timings.
// https://github.com/bevyengine/bevy/blob/main/examples/stress_tests/transform_hierarchy.rs
const worldFixture = WORLD_CPU_SETUP + `
world:start()

prefab.define({def_id='measure.2d',
 class=object_2d})
prefab.define({def_id='measure.3d',
 class=object_3d})
local options<const> = {}
local branches2<const>, branches3<const> = {}, {}
local selected_width=1
local leaf2, leaf3
local build<const> = function(id, width)
 local root<const> = world:spawn(id, options)
 local child
 for index=1,width do
  child=world:spawn(id,options)
  assert(hierarchy.reparent(child,root,false)==hierarchy.committed)
  hierarchy.resolve(child)
 end
 return root, child
end
local complete<const> = function(context,result)
 assert(result==hierarchy.committed)
 context.completed=context.completed+1
end
local retired<const> = setmetatable({}, {__mode='v'})
local context<const> = {completed=0}
local anchor2, anchor3
probe = {
 graph=world._spatial_hierarchy, retired=retired,
 admit=function()
  branches2[1],leaf2=build('measure.2d',1)
  branches3[1],leaf3=build('measure.3d',1)
  branches2[2]=build('measure.2d',8)
  branches3[2]=build('measure.3d',8)
  branches2[3]=build('measure.2d',32)
  branches3[3]=build('measure.3d',32)
  anchor2=world:spawn('measure.2d',options)
  anchor3=world:spawn('measure.3d',options)
  hierarchy.resolve(anchor2)
  hierarchy.resolve(anchor3)
 end,
 unrelated=function(count)
  for index=1,count do
   local id<const> = index%2==0 and 'measure.2d' or 'measure.3d'
   hierarchy.resolve(world:spawn(id,options))
  end
 end,
 select_width=function(index) selected_width=index end,
 leaf2=function(count)
  for index=1,count do hierarchy.write_origin2(leaf2,index,-index); hierarchy.resolve(leaf2) end
 end,
 leaf3=function(count)
  for index=1,count do hierarchy.write_origin3(leaf3,index,-index,index*2); hierarchy.resolve(leaf3) end
 end,
 branch2=function(count)
  local root<const> = branches2[selected_width]
  for index=1,count do
   hierarchy.write_origin2(root,index,-index)
   local child=root._first_child
   while child~=nil do hierarchy.resolve(child); child=child._next_sibling end
  end
 end,
 branch3=function(count)
  local root<const> = branches3[selected_width]
  for index=1,count do
   hierarchy.write_origin3(root,index,-index,index*2)
   local child=root._first_child
   while child~=nil do hierarchy.resolve(child); child=child._next_sibling end
  end
 end,
 churn=function(count)
  for index=1,count do
   local a<const> = world:spawn('measure.2d',options)
   local b<const> = world:spawn('measure.3d',options)
   retired[1],retired[2]=a,b
   world:_open_mutation_barrier()
   world:reparent(a,anchor2,false,complete,context)
   world:reparent(b,anchor3,false,complete,context)
   world:_commit_mutation_barrier()
   hierarchy.resolve(a)
   hierarchy.resolve(b)
   world:_open_mutation_barrier()
   world:reparent(a,nil,true,complete,context)
   world:reparent(b,nil,true,complete,context)
   world:_commit_mutation_barrier()
   world:_open_mutation_barrier()
   a:mark_for_disposal()
   b:mark_for_disposal()
   world:_commit_mutation_barrier()
   assert(a.world==nil and b.world==nil and a._hierarchy==nil and b._hierarchy==nil)
  end
 end,
 steady=function(count)
  for index=1,count do
   anchor2:set_position(index,-index)
   anchor3:set_position(index,-index,index*2)
   hierarchy.resolve(anchor2)
   hierarchy.resolve(anchor3)
  end
 end,
 check=function()
  assert(not world._mutation_barrier_open and world._pending_mutation_mask==0)
  assert(world._pending_admission_count==0 and world._pending_disposal_count==0
   and world._pending_reparent_count==0 and world._pending_component_count==0
   and world._pending_component_attach_count==0 and world._pending_component_detach_count==0
   and world._pending_object_count==0)
  assert(next(world._pending_admissions)==nil and next(world._pending_disposals)==nil
   and next(world._pending_reparent_targets)==nil and next(world._pending_reparent_parents)==nil
   and next(world._pending_reparent_modes)==nil and next(world._pending_reparent_callbacks)==nil
   and next(world._pending_reparent_contexts)==nil and next(world._pending_components)==nil
   and next(world._pending_component_attaches)==nil and next(world._pending_component_detaches)==nil
   and next(world._pending_objects)==nil)
  for index=1,world._spatial_hierarchy._scratch_capacity do
   assert(world._spatial_hierarchy._scratch[index]==false)
  end
  return context.completed
 end,
}
`;

function heapObjects(cpu: CPU) {
	const records = allocatedObjectRecords(cpu);
	let tables = 0;
	let closures = 0;
	for (const address of records) {
		const kind = cpu.memory.readRamRecordByte(address);
		if (kind === ValueTag.Table) ++tables;
		if (kind === ValueTag.Closure) ++closures;
	}
	return { objects: records.length, tables, closures };
}

for (const optLevel of [3] as const) {
	let worldImages: ReturnType<typeof compileCartlibProgram>['images'] | undefined;
	const newWorldCpu = () => {
		// Both measurements use the same linked code, but boot fresh RAM and CPU state.
		const images = worldImages ??= compileCartlibProgram(worldFixture, { optLevel, modules: WORLD_CPU_MODULES }).images;
		const { cpu } = createTestBlua32PairCpu(images);
		return { cpu, images };
	};
	test(`spatial CPU: unrelated World size does not tax a changed leaf or dirty branch (O${optLevel})`, t => {
		const { cpu, images } = newWorldCpu();
		const initialHeap = nativeHeapReference(cpu).luaHeap.usedBytes();
		runGuestToHalt(cpu, 20_000_000);
		const bootCycles = 20_000_000 - cpu.instructionBudgetRemaining;
		const bootAllocatedBytes = nativeHeapReference(cpu).luaHeap.usedBytes() - initialHeap;
		const probe = valuePayload(readStockGlobalValue(cpu.memory, nativeHeapReference(cpu).stringPool.find('probe')!));
		const before = collectReferenceHeapBytes(cpu);
		const beforeObjects = heapObjects(cpu);
		const admissionCycles = runCompletionClosure(cpu, asClosure(nativeHeapReference(cpu).gc.tables.getStringKey(probe, nativeHeapReference(cpu).stringPool.find('admit')!), nativeHeapReference(cpu).gc), []);
		const admittedAllocated = nativeHeapReference(cpu).luaHeap.usedBytes() - before;
		const admittedRetained = collectReferenceHeapBytes(cpu) - before;
		const admittedObjects = heapObjects(cpu);
		const graph = valuePayload(nativeHeapReference(cpu).gc.tables.getStringKey(probe, nativeHeapReference(cpu).stringPool.find('graph')!));
		const baseCount = nativeHeapReference(cpu).gc.tables.getStringKey(graph, nativeHeapReference(cpu).stringPool.find('_count')!);
		const rows = [];
		for (const unrelated of [0, 256]) {
			if (unrelated !== 0) runCompletionClosure(cpu, asClosure(nativeHeapReference(cpu).gc.tables.getStringKey(probe, nativeHeapReference(cpu).stringPool.find('unrelated')!), nativeHeapReference(cpu).gc), [valueInteger(unrelated)]);
			const leafCycles = [];
			const branchCycles: number[][] = [];
			for (const dimension of [2, 3]) {
				const leaf = asClosure(nativeHeapReference(cpu).gc.tables.getStringKey(probe, nativeHeapReference(cpu).stringPool.find(`leaf${dimension}`)!), nativeHeapReference(cpu).gc);
				const leafProfile = profileWarmGuestKernel(cpu, leaf, 128);
				assert.equal(leafProfile.reservations, 0);
				assert.equal(leafProfile.reservedBytes, 0);
				assert.equal(leafProfile.retainedAfter, leafProfile.retainedBefore);
				leafCycles.push(leafProfile.cycles);
				const branch = asClosure(nativeHeapReference(cpu).gc.tables.getStringKey(probe, nativeHeapReference(cpu).stringPool.find(`branch${dimension}`)!), nativeHeapReference(cpu).gc);
				const widths = [];
				for (let index = 1; index <= 3; index += 1) {
					runCompletionClosure(cpu, asClosure(nativeHeapReference(cpu).gc.tables.getStringKey(probe, nativeHeapReference(cpu).stringPool.find('select_width')!), nativeHeapReference(cpu).gc), [valueInteger(index)]);
					const branchProfile = profileWarmGuestKernel(cpu, branch, 128);
					widths.push(branchProfile.cycles);
					assert.equal(branchProfile.reservations, 0);
					assert.equal(branchProfile.reservedBytes, 0);
					assert.equal(branchProfile.retainedAfter, branchProfile.retainedBefore);
				}
				// A fixed root charge plus one identical sibling charge. The equality
				// compares slopes, not a frozen compiler-specific cycle threshold.
				assert.ok(widths[1] > widths[0]);
				assert.equal((widths[1] - widths[0]) * 31, (widths[2] - widths[0]) * 7);
				branchCycles.push(widths);
			}
			rows.push({ unrelated, leafCycles, branchCycles });
		}
		assert.deepEqual(rows[1].leafCycles, rows[0].leafCycles);
		assert.deepEqual(rows[1].branchCycles, rows[0].branchCycles);
		runCompletionClosure(cpu, asClosure(nativeHeapReference(cpu).gc.tables.getStringKey(probe, nativeHeapReference(cpu).stringPool.find('check')!), nativeHeapReference(cpu).gc), []);
		t.diagnostic(JSON.stringify({ optLevel, iterations: 128, widths: [1, 8, 32], baseCount, rows,
			bootCycles, bootAllocatedBytes, bootRetainedBytes: before - initialHeap, admissionCycles, admittedAllocated, admittedRetained,
			admittedObjects: admittedObjects.objects - beforeObjects.objects,
			admittedTables: admittedObjects.tables - beforeObjects.tables,
			linkedCodeBytes: images.cartImage.textBytes.byteLength, configuredBssBytes: images.cartImage.header.bssByteCount,
			scratchSlots: nativeHeapReference(cpu).gc.tables.getStringKey(graph, nativeHeapReference(cpu).stringPool.find('_scratch_capacity')!) }));
	});

	test(`spatial CPU: World churn retires identities and reuses bounded retained storage (O${optLevel})`, t => {
		const { cpu, images } = newWorldCpu();
		runGuestToHalt(cpu, 20_000_000);
		const probe = valuePayload(readStockGlobalValue(cpu.memory, nativeHeapReference(cpu).stringPool.find('probe')!));
		runCompletionClosure(cpu, asClosure(nativeHeapReference(cpu).gc.tables.getStringKey(probe, nativeHeapReference(cpu).stringPool.find('admit')!), nativeHeapReference(cpu).gc), []);
		const churn = asClosure(nativeHeapReference(cpu).gc.tables.getStringKey(probe, nativeHeapReference(cpu).stringPool.find('churn')!), nativeHeapReference(cpu).gc);
		const graph = valuePayload(nativeHeapReference(cpu).gc.tables.getStringKey(probe, nativeHeapReference(cpu).stringPool.find('graph')!));
		const scratch = nativeHeapReference(cpu).gc.tables.getStringKey(graph, nativeHeapReference(cpu).stringPool.find('_scratch')!);
		// Warm the actual measurement shape, including managed queues and the
		// event-port weak-key cache's rehash/collection cycle. A shorter warmup
		// can leave that cache at a different capacity despite equal live keys.
		profileWarmGuestKernel(cpu, churn, 16);
		const retained = collectReferenceHeapBytes(cpu);
		const objects = heapObjects(cpu);
		const scratchSlots = nativeHeapReference(cpu).gc.tables.getStringKey(graph, nativeHeapReference(cpu).stringPool.find('_scratch_capacity')!);
		const measurements = [];
		for (let batch = 0; batch < 3; batch += 1) {
			const profile = profileWarmGuestKernel(cpu, churn, 16);
			assert.ok(profile.reservations > 0, 'public gameplay identities have real allocation costs');
			assert.ok(profile.reservedBytes > 0);
			assert.equal(collectReferenceHeapBytes(cpu), retained, 'retired instances must not accumulate in queues or scratch');
			assert.deepEqual(heapObjects(cpu), objects);
			assert.equal(nativeHeapReference(cpu).gc.tables.getStringKey(graph, nativeHeapReference(cpu).stringPool.find('_scratch')!), scratch);
			assert.equal(nativeHeapReference(cpu).gc.tables.getStringKey(graph, nativeHeapReference(cpu).stringPool.find('_scratch_capacity')!), scratchSlots);
			const retired = valuePayload(nativeHeapReference(cpu).gc.tables.getStringKey(probe, nativeHeapReference(cpu).stringPool.find('retired')!));
			for (let index = 1; index <= 2; index += 1) assert.equal(nativeHeapReference(cpu).gc.tables.getInteger(retired, index), valueNil());
			runCompletionClosure(cpu, asClosure(nativeHeapReference(cpu).gc.tables.getStringKey(probe, nativeHeapReference(cpu).stringPool.find('check')!), nativeHeapReference(cpu).gc), []);
			measurements.push({ ...profile, collectedRetained: retained });
		}
		const steady = profileWarmGuestKernel(cpu, asClosure(nativeHeapReference(cpu).gc.tables.getStringKey(probe, nativeHeapReference(cpu).stringPool.find('steady')!), nativeHeapReference(cpu).gc), 512);
		assert.equal(steady.reservations, 0);
		assert.equal(steady.reservedBytes, 0);
		assert.equal(steady.retainedAfter, steady.retainedBefore);
		t.diagnostic(JSON.stringify({ optLevel, publicObjectsPerIteration: 2, spatialComponentsPerIteration: 0,
			measurements, steady, retainedObjects: objects, scratchSlots,
			linkedCodeBytes: images.cartImage.textBytes.byteLength, configuredBssBytes: images.cartImage.header.bssByteCount,
			topologyCompilation: 'fixed linked functions; no topology-specific generated evaluator' }));
	});
}

// Deliberately a storage/access microkernel, NOT a second hierarchy backend.
// Both representations use the same coefficients, expression grouping, record
// count, linked-next traversal and iteration counts. The BSS candidate exercises
// compiler-emitted f64 loads/stores (including fractional coefficients), rather
// than treating typed syntax as a speed or total-workload proof.
function storageFixture(dimension: 2 | 3, typed: boolean) {
	const axes = dimension === 2 ? ['x', 'y'] : ['x', 'y', 'z'];
	const fields = [...axes.flatMap(column => axes.map(row => column + row)), ...axes.map(axis => 'o' + axis)];
	const capacity = 32;
	const declaration = typed
		? `struct pose\n${fields.map(field => `${field}: f64`).join('\n')}\nnext: word\nend\nbss records: pose[${capacity}]`
		: 'local records<const> = {}';
	const node = (name: string, index: string) => typed
		? `local ${name}<const>: *pose = &records[${index}]`
		: `local ${name}<const> = records[${index}]`;
	const initialize = fields.map((field, index) => `node.${field}=${index + 0.25}`).join('\n');
	const composition = axes.flatMap(column => axes.map(row =>
		`out.${column + row}=${axes.map(axis => `left.${axis + row}*right.${column + axis}`).join('+')}`))
		.concat(axes.map(row => `out.o${row}=${axes.map(axis => `left.${axis + row}*right.o${axis}`).join('+')}+left.o${row}`)).join('\n');
	return `${declaration}
for index=0,${capacity - 1} do
 ${typed ? '' : 'records[index]={}'}
 ${node('node', 'index')}
 ${initialize}
 node.next=index+1
end
${node('left', '0')}
${node('right', '1')}
${node('out', '2')}
probe = {
 clean=function(count)
  local sum=0
  for index=1,count do sum=sum+${axes.map(axis => `out.o${axis}`).join('+')} end
  return sum
 end,
 motion=function(count)
  for index=1,count do
   ${axes.map((axis, i) => `out.o${axis}=index+${i + 0.25}`).join('\n')}
  end
  return ${axes.map(axis => `out.o${axis}`).join('+')}
 end,
 compose=function(count)
  for index=1,count do
   ${composition}
  end
  return ${fields.map(field => `out.${field}`).join('+')}
 end,
 traverse=function(count)
  local sum=0
  for index=1,count do
   local cursor=0
   while cursor<${capacity} do
    ${node('current', 'cursor')}
    sum=sum+${axes.map(axis => `current.o${axis}`).join('+')}
    cursor=current.next
   end
  end
  return sum
 end,
}
`;
}

for (const optLevel of [3] as const) for (const dimension of [2, 3] as const) {
	test(`spatial CPU: flat scalar versus configured typed f64 BSS kernels (${dimension}D O${optLevel})`, t => {
		const rows = [];
		for (const typed of [false, true]) {
			const source = storageFixture(dimension, typed);
			const compiled = compileHeapServiceSystem(source, optLevel, [], 'storage-kernels');
			const linked = linkTestSystemBlua32(compiled);
			const { cpu } = createTestSystemCpu(linked);
			const initialHeap = nativeHeapReference(cpu).luaHeap.usedBytes();
			runGuestToHalt(cpu, 10_000_000);
			const admissionCycles = 10_000_000 - cpu.instructionBudgetRemaining;
			const allocatedBytes = nativeHeapReference(cpu).luaHeap.usedBytes() - initialHeap;
			const retainedBytes = collectReferenceHeapBytes(cpu) - initialHeap;
			const objects = heapObjects(cpu);
			const probe = valuePayload(readStockGlobalValue(cpu.memory, nativeHeapReference(cpu).stringPool.find('probe')!));
			const kernels = [];
			for (const name of ['clean', 'motion', 'compose', 'traverse']) {
				const kernel = asClosure(nativeHeapReference(cpu).gc.tables.getStringKey(probe, nativeHeapReference(cpu).stringPool.find(name)!), nativeHeapReference(cpu).gc);
				const emitted = linked.image.functions.find(fn => fn.address === readStockClosureBinding(cpu.memory, kernel).functionAddress)!;
				let typedWordAccesses = 0;
				for (let pc = emitted.codeAddress; pc < emitted.codeAddress + emitted.codeByteCount; pc += INSTRUCTION_BYTES) {
					const instruction = describeBlua32InstructionAtPc(linked.image, null, pc);
					assert.notEqual(instruction.op, OpCode.SVC, 'synthetic kernels do not enter allocating firmware');
					assert.notEqual(instruction.op, OpCode.CALL, 'synthetic kernels contain no per-coefficient accessor calls');
					if ((instruction.op === OpCode.LOAD_MEM_D || instruction.op === OpCode.STORE_MEM_D)
						&& instruction.operands.some(operand => operand.field === 'c' && operand.text === String(MemoryAccessKind.U32LE))) typedWordAccesses += 1;
				}
				if (typed) assert.ok(typedWordAccesses > 0, `${name} must execute ordinary word accesses to typed memory`);
				const profile = profileWarmGuestKernel(cpu, kernel, 256);
				assert.equal(profile.reservations, 0);
				assert.equal(profile.reservedBytes, 0);
				assert.equal(profile.retainedAfter, profile.retainedBefore);
				kernels.push({ name, ...profile, completion: materializeCpuCompletionValues(cpu),
					kernelCodeBytes: emitted.codeByteCount, maxStackSlots: emitted.maxStack, typedWordAccesses });
			}
			rows.push({ representation: typed ? 'typed-f64-BSS' : 'flat-scalar-tables', dimension, optLevel,
				capacity: 32, admissionCycles, allocatedBytes, retainedBytes, ...objects,
				linkedCodeBytes: linked.image.textBytes.byteLength, configuredBssBytes: linked.image.header.bssByteCount, kernels });
		}
		for (let index = 0; index < rows[0].kernels.length; index += 1) {
			assert.deepEqual(rows[1].kernels[index].completion, rows[0].kernels[index].completion,
				`${rows[0].kernels[index].name}: storage must not change arithmetic or traversal results`);
		}
		assert.equal(rows[1].tables, rows[0].tables - 33, 'configured BSS replaces one record list and 32 numeric tables');
		assert.equal(rows[0].configuredBssBytes, 0);
		assert.equal(rows[1].configuredBssBytes, 32 * ((dimension * dimension + dimension) * 8 + 4));
		for (const row of rows) t.diagnostic(JSON.stringify(row));
	});
}

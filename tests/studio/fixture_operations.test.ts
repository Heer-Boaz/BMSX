import assert from 'node:assert/strict';
import test, { type TestContext } from 'node:test';
import { OffscreenMachine } from '../../hosts/common/offscreen_machine';
import { FixtureOperations, type FixtureOutput } from '../../ide/testing/fixture_operations';
import { TestInput } from '../../ide/testing/input';
import { valueBool, valueFloat, valueFloatBits, valueInteger, valueNil, valueString, valueTable, valuePayload, type Value } from '../../machine/ts/machine/cpu/value';
import { PSX_MACHINE_SPEC } from '../../machine/ts/spec/bmsx/model';
import { writeTestBlua32Rom } from '../helpers/blua32';
import { linkManagedTestSystem } from '../helpers/managed_system';
import { runGuestToHalt } from '../helpers/cpu_execution';
import { StockStringIndex } from '../../toolchain/ts/firmware/stock_string_index';
import { readStockGlobalValue } from '../../toolchain/ts/firmware/stock_global_bank';
import { afterTest } from '../helpers/test_cleanup';

const rom = writeTestBlua32Rom(linkManagedTestSystem(`
rodata operations: string[12] = { 'key', 'KeyA', 'press', 'a', 'fsm', 'actioneffects', 'log', 'ticks', 'capture', 'accepted', 'unsupported', 'boundary' }
receipt = { other = true, reached = false }
halt_until_irq
receipt.reached = 0
halt_until_irq
`, 0));

function fixture(t: TestContext) {
	const input = new TestInput(), target = new OffscreenMachine(rom, [null, null], PSX_MACHINE_SPEC, input);
	afterTest(t, () => target.dispose());
	const cpu = target.runtime.machine.cpu, pool = new StockStringIndex(cpu.memory);
	runGuestToHalt(cpu, 2_000_000);
	const receipt = valuePayload(readStockGlobalValue(cpu.memory, pool.find('receipt')!));
	return { target, input, cpu, pool, receipt };
}

test('fixture publication follows the guest receipt rather than another truthy field', t => {
	const { target, input, cpu, pool, receipt } = fixture(t);
	const output: FixtureOutput = {
		log() { assert.fail('Boundary waiting does not publish a log.'); },
		captureRequested() { assert.fail('Boundary waiting does not request a capture.'); },
		captured() { assert.fail('Boundary waiting does not publish a capture.'); },
		observeFsm() { assert.fail('Boundary waiting does not subscribe to an FSM recorder.'); },
		observeActionEffects() { assert.fail('Boundary waiting does not subscribe to an effect recorder.'); },
	};
	let bindingChanges = 0;
	const operations = new FixtureOperations(target, input, output, () => { bindingChanges++; });
	operations.accept([valueNil(), valueString(pool.find('boundary')!), valueTable(receipt), valueInteger(100)]);
	assert.equal(operations.observesPublication, true);
	assert.equal(operations.shouldStopAtPublication(), false, 'an unrelated true field cannot publish the boundary');
	cpu.clearHaltUntilIrq();
	runGuestToHalt(cpu, 100_000);
	assert.equal(operations.shouldStopAtPublication(), true);
	const args: Value[] = [];
	assert.equal(operations.advance(args, 0), true);
	assert.equal(args[1], valueInteger(0), 'the actual reached result is returned to the compiled fixture');
	assert.equal(operations.waiting, false);
	assert.equal(bindingChanges, 2, 'entering and retiring the boundary update its execution-hook admission');
});

test('fixture wire values decode at input/wait boundaries and replies remain encoded Values', t => {
	const { target, input, pool, receipt: recorder } = fixture(t), frame = target.runtime.frameScheduler;
	const logs: Value[] = [], captures: (number|string)[][] = [];
	const output: FixtureOutput = {
		log(_tick,value) {logs.push(value);},
		captureRequested(tick,label) {captures.push([tick,label]);},
		captured(sequence,label) {captures.push([sequence,label]);},
		observeFsm(value) {assert.equal(value,recorder);},
		observeActionEffects(value) {assert.equal(value,recorder);},
	};
	const operations = new FixtureOperations(target,input,output,()=>{});
	const key = t.mock.method(input,'key'), press = t.mock.method(input,'press');
	const operation = (name: string,...args: Value[]) => [valueNil(),valueString(pool.find(name)!),...args];
	operations.accept(operation('key',valueString(pool.find('KeyA')!),valueBool(false),valueNil()));
	assert.deepEqual(key.mock.calls.at(-1)!.arguments,['KeyA',false,null]); operations.cancel();
	operations.accept(operation('press',valueString(pool.find('a')!),valueFloat(2),valueFloat(1)));
	assert.deepEqual(press.mock.calls.at(-1)!.arguments,['a',2,1]); operations.cancel();
	operations.accept(operation('fsm',valueTable(recorder)));
	operations.accept(operation('actioneffects',valueTable(recorder)));
	operations.accept(operation('log',valueFloatBits(0xffc54321)));
	assert.deepEqual(logs,[valueFloatBits(0xffc54321)]);
	t.mock.method(target,'advanceGame',()=>true);
	const args: Value[] = [];
	frame.lastTickSequence = 10;
	operations.accept(operation('ticks',valueInteger(16777217)));
	frame.lastTickSequence = 16777226; assert.equal(operations.advance(args,0),false);
	frame.lastTickSequence++; assert.equal(operations.advance(args,0),true,'Integer ticks are not narrowed to binary32');
	frame.lastTickSequence = 20;
	operations.accept(operation('ticks',valueFloat(1.5)));
	frame.lastTickSequence = 21; assert.equal(operations.advance(args,0),false);
	frame.lastTickSequence = 22; assert.equal(operations.advance(args,0),true);

	operations.accept(operation('capture',valueString(pool.find('accepted')!)));
	t.mock.method(target,'present',()=>true);
	t.mock.getter(target.presenter,'presentationSequence',()=>0x80000001);
	frame.lastTickSequence++;
	assert.equal(operations.advance(args,0),true);
	assert.equal(args[1],valueInteger(0x80000001));
	assert.deepEqual(captures,[[22,'accepted'],[0x80000001,'accepted']]);
	assert.equal(operations.accept(operation('unsupported')),'unsupported');
});

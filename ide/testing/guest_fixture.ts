import { FixtureMachine } from './fixture_machine';
import { stockTables } from '../../toolchain/ts/firmware/stock_tables';
import { FixtureCommand } from '../../toolchain/ts/rompack/integration_test_driver';
import { asStringId, isTruthy, valueIsInteger, valuePayload, type Value } from '../../machine/ts/machine/cpu/value';

const phases = new Map([['setup', FixtureCommand.Setup], ['body', FixtureCommand.Body], ['teardown', FixtureCommand.Teardown]]);

/** Transport only: the cartridge's statement probe dispatches phases. */
export class GuestFixture extends FixtureMachine {
	public readonly values: Value[] = [];
	public bind(caseName: string | null): void {
		const { memory } = this.runtime.machine, port = this.program.integrationPort!;
		memory.writeMappedWord(port.selection, this.program.suite.tests.findIndex(test => test.name === caseName));
		memory.writeMappedWord(port.command, FixtureCommand.Bind);
		this.initialized = this.callPending = true;
	}

	public atPublication(pc: number): boolean {
		const port = this.program.integrationPort!;
		return this.callPending && port.waitPcs.has(pc) && this.runtime.machine.memory.readMappedWord(port.command) === 0;
	}

	public advance(args: readonly Value[], cycles: number): boolean {
		const { machine } = this.runtime, port = this.program.integrationPort!;
		this.lastCallCycles = 0;
		if (machine.scheduler.acceptedCpuCycles !== 0) return false;
		if (!this.callPending) {
			const phase = this.stringIndex.toString(asStringId(args[0]));
			const kind = args.length < 2 ? 0 : valueIsInteger(args[1]) ? 2 : 1;
			machine.memory.writeMappedWord(port.argumentKind, kind);
			if (kind !== 0) machine.memory.writeMappedWord(port.argument, kind === 2 ? valuePayload(args[1]) : +isTruthy(args[1]));
			machine.memory.writeMappedWord(port.command, phases.get(phase)!);
			this.callPending = true;
		}
		const before = machine.scheduler.nowCycles;
		this.clockGuest(cycles);
		this.lastCallCycles = machine.scheduler.nowCycles - before;
		if (!this.atPublication(machine.cpu.pc)) return false;
		const tables = stockTables(machine.memory);
		const reply = valuePayload(tables.getStringKey(this.executionModule(), this.stringIndex.find('reply')!));
		for (let i = 0; i < 5; ++i) this.values[i] = tables.getInteger(reply, i + 1);
		this.callPending = false;
		return true;
	}

	public releaseGame(): void {
		this.runtime.machine.memory.writeMappedWord(this.program.integrationPort!.command, FixtureCommand.Play);
	}

	public cancelPhase(phase: string): void {
		this.runtime.machine.memory.writeMappedWord(this.program.integrationPort!.command,
			phases.get(phase)! + FixtureCommand.CancelSetup - FixtureCommand.Setup);
		this.callPending = true;
	}
}

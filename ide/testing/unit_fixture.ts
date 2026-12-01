import { stockTables } from '../../toolchain/ts/firmware/stock_tables';
import { type ObservedValue } from '../../toolchain/ts/firmware/observed_value';
import { observedWord } from '../../toolchain/ts/firmware/observed_value';
import { FixtureMachine } from './fixture_machine';

export class UnitFixture extends FixtureMachine {
	public readonly values: ObservedValue[] = [];
	private reply = 0;

	public bind(caseName: string): void {
		const port = this.program.unitPort!;
		this.runtime.machine.memory.writeMappedWord(port.selection, this.program.suite.tests.findIndex(test => test.name === caseName));
		this.runtime.machine.memory.writeMappedWord(port.command, 1);
		this.initialized = this.callPending = true;
	}

	public atPublication(pc: number): boolean {
		const port = this.program.unitPort!;
		return port.waitPcs.has(pc) && this.runtime.machine.memory.readMappedWord(port.command) === 0;
	}

	public advance(_args: readonly ObservedValue[], cycles: number): boolean {
		const { machine } = this.runtime, port = this.program.unitPort!;
		this.lastCallCycles = 0;
		if (machine.scheduler.acceptedCpuCycles !== 0) return false;
		if (!this.callPending) {
			machine.memory.writeMappedWord(port.command, 1);
			this.callPending = true;
		}
		const before = machine.scheduler.nowCycles;
		this.clockGuest(cycles);
		this.lastCallCycles = machine.scheduler.nowCycles - before;
		if (!this.atPublication(machine.cpu.pc)) return false;
		const tables = stockTables(machine.memory);
		if (this.reply === 0) this.reply = observedWord(tables.getStringKey(this.executionModule(), this.stringIndex.find('reply')!));
		for (let i = 0; i < 3; i++) this.values[i] = tables.getInteger(this.reply, i + 1);
		this.callPending = false;
		return true;
	}

	public cancelPhase(): void {
		this.runtime.machine.memory.writeMappedWord(this.program.unitPort!.command, 2);
		this.callPending = true;
	}
}

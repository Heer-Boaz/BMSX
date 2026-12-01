import { stockTables } from '../../toolchain/ts/firmware/stock_tables';
import { readStockGlobalValue } from '../../toolchain/ts/firmware/stock_global_bank';
import { StockStringIndex } from '../../toolchain/ts/firmware/stock_string_index';
import { observedWord } from '../../toolchain/ts/firmware/observed_value';
import type { Runtime } from '../../machine/ts/machine/runtime/runtime';
import type { FrameState } from '../../machine/ts/machine/runtime/frame/state';
import type { ExecutionDomainId } from '../../machine/ts/spec/blua32/execution_domain';
import { buildModuleExportSlotName } from '../../toolchain/ts/lua/module_path';
import { TEST_EXECUTION_MODULE_PATH, type BuiltTestCartridge } from '../../toolchain/ts/rompack/test_cartridge';

const EXECUTION_SLOT = buildModuleExportSlotName(TEST_EXECUTION_MODULE_PATH, []);

/** Boot and clock grants are shared by the isolated test targets. */
export class FixtureMachine {
	public initialized = false;
	public entryReached = false;
	public callPending = false;
	public lastCallCycles = 0;
	public readonly stringIndex: StockStringIndex;
	protected readonly stoppedGrant: FrameState = {
		cycleBudgetRemaining: 0, cycleBudgetGranted: 0, cycleCarryGranted: 0, activeCpuUsedCycles: 0,
	};
	public constructor(public readonly runtime: Runtime, public readonly program: BuiltTestCartridge) {
		this.stringIndex = new StockStringIndex(runtime.machine.memory);
	}
	/** Composed into the target owner's hook, never installed over its debugger. */
	public observeInitialization(domain: ExecutionDomainId, pc: number): boolean {
		this.entryReached = domain === 0 && pc === this.program.entryCodeAddress;
		return this.entryReached;
	}

	public clockGuest(cycles: number): void {
		if (this.runtime.machine.scheduler.acceptedCpuCycles !== 0) return;
		this.runtime.vblank.beginTick();
		this.stoppedGrant.cycleBudgetRemaining = cycles;
		this.stoppedGrant.cycleBudgetGranted = cycles;
		if (this.runtime.machine.cpu.isHaltedUntilIrq() || this.runtime.machine.systemController.cpuHeld())
			this.runtime.cpuExecution.runStoppedCpu(this.stoppedGrant);
		else this.runtime.cpuExecution.runWithBudget(this.stoppedGrant);
	}

	protected executionModule(): number {
		return observedWord(readStockGlobalValue(this.runtime.machine.memory, this.stringIndex.find(EXECUTION_SLOT)!));
	}

	/** The compiled context retains recorder roots across history restore. No phase call or heap scan is needed. */
	public readContext(): number {
		const cpu = this.runtime.machine.cpu;
		const execution = this.executionModule();
		return observedWord(stockTables(cpu.memory).getStringKey(execution, this.stringIndex.find('context')!));
	}

}

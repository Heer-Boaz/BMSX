import type { Runtime } from 'bmsx-machine/machine/runtime/runtime';
import { applyRuntimeSaveState, captureRuntimeSaveState, type RuntimeSaveState } from 'bmsx-machine/machine/runtime/save_state';
import { isTruthy, valueString } from 'bmsx-machine/machine/cpu/values/value';
import { SYSTEM_RESOURCE_DOMAIN } from '../../../common/resource';
import { readRuntimeLuaModuleExport } from '../../../runtime/lua_inspection';
import type { RuntimeSourceState } from '../../../runtime/sources';
import { SuspendedGuestSession } from '../../../runtime/suspended_guest';
import { OffscreenExecution } from './offscreen_execution';

/**
 * Asks a paused game a question in cart Lua. The Lua runs on an offscreen copy of the machine: on the game's
 * own CPU it would take cycles from the game and end its recorded history.
 */
export class LuaCondition {
	private readonly copy: OffscreenExecution;
	private readonly guest: SuspendedGuestSession;
	private state: RuntimeSaveState | undefined;
	public constructor(private readonly runtime: Runtime, private readonly sources: RuntimeSourceState, private readonly expression: string) {
		this.copy = new OffscreenExecution({ systemRom: sources.systemRom.bytes, cartridgeRom: sources.cartridge!.rom.bytes,
			machineModel: runtime.model, currentBlua32Media: sources.currentBlua32Media });
		this.guest = new SuspendedGuestSession(this.copy.runtime);
	}

	public async evaluate(): Promise<{ met: boolean } | { error: string }> {
		this.state = captureRuntimeSaveState(this.runtime, this.state);
		applyRuntimeSaveState(this.copy.runtime, this.state);
		const { stringPool } = this.copy.runtime.machine.cpu;
		const repl = readRuntimeLuaModuleExport(this.sources, this.guest, SYSTEM_RESOURCE_DOMAIN, 'shell/repl');
		if (repl.kind !== 'value') throw new Error('The installed BIOS does not contain shell/repl. Rebuild and reboot the BIOS.');
		const [succeeded, value] = await this.copy.call(this.guest.readStringMember(repl.value, 'evaluate'),
			[`return ${this.expression}`, '=until', 'cart'].map(text => valueString(stringPool.intern(text))));
		return isTruthy(succeeded) ? { met: value !== undefined && isTruthy(value) } : { error: this.guest.formatValue(value) };
	}
	public dispose(): Promise<void> { return this.copy.dispose(); }
}

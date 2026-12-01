import type { RuntimeStackFrame } from './stack_trace';
import { valuePayload } from '../../machine/ts/machine/cpu/value';
import type { SourceRange } from '../../toolchain/ts/lua/source_range';
import { Blua32GlobalRegisterFile } from './sources';
import type { RuntimeLuaFrameBinding, RuntimeLuaFrameScope } from './lua_inspection';
import { SuspendedGuestValueKind, type SuspendedGuestSession, type SuspendedGuestValue } from './suspended_guest';

export type InspectedValue = {
	readonly kind: 'nil' | 'boolean' | 'integer' | 'float' | 'string' | 'table' | 'record' | 'function' | 'thread';
	readonly display: string;
	readonly reference?: string;
};
export type InspectedEntry = {
	readonly key: InspectedValue;
	readonly value: InspectedValue | { readonly kind: 'unavailable'; readonly reason: 'no-live-location'; readonly display: string; readonly reference?: never }
		| { readonly kind: 'type'; readonly display: string; readonly reference?: never }
		| { readonly kind: 'address'; readonly address: number; readonly display: string; readonly reference?: never };
	readonly registerFile?: 'ordinary' | 'system';
	readonly definition?: SourceRange | null;
	/** Present for lexical bindings only; does not make the referenced object immutable. */
	readonly isConst?: boolean;
};
type GlobalBinding = readonly [name: string, registerFile: Blua32GlobalRegisterFile];
type Container =
	| { kind: 'globals'; names: ReadonlyMap<string, Blua32GlobalRegisterFile>; bindings?: readonly GlobalBinding[] }
	| { kind: RuntimeLuaFrameScope['kind']; frame: RuntimeStackFrame; bindings: readonly RuntimeLuaFrameBinding[] }
	| { kind: 'table'; value: SuspendedGuestValue; entries?: readonly (readonly [SuspendedGuestValue, SuspendedGuestValue])[] }
	| { kind: 'record'; value: SuspendedGuestValue; fields?: readonly (readonly [string, SuspendedGuestValue])[] };
const VALUE_KINDS: Record<SuspendedGuestValueKind, InspectedValue['kind']> = {
	[SuspendedGuestValueKind.Nil]: 'nil', [SuspendedGuestValueKind.Boolean]: 'boolean',
	[SuspendedGuestValueKind.Integer]: 'integer', [SuspendedGuestValueKind.Float]: 'float', [SuspendedGuestValueKind.String]: 'string',
	[SuspendedGuestValueKind.Table]: 'table', [SuspendedGuestValueKind.Function]: 'function',
	[SuspendedGuestValueKind.Thread]: 'thread',
	[SuspendedGuestValueKind.Record]: 'record',
};

/** Borrowed values of one physical suspension. Frame containers bind actual frames, never the active CPU index. */
export class InspectionValues {
	private readonly containers = new Map<string, Container>();
	private readonly tables = new Map<number, string>();
	public constructor(private readonly id: string, private guest: SuspendedGuestSession | undefined) {}

	public globals(names: ReadonlyMap<string, Blua32GlobalRegisterFile>): string {
		return this.add({ kind: 'globals', names });
	}
	public frame(kind: RuntimeLuaFrameScope['kind'], frame: RuntimeStackFrame, bindings: readonly RuntimeLuaFrameBinding[]): string {
		return this.add({ kind, frame, bindings });
	}
	private add(container: Container): string {
		const reference = `${this.id}/${this.containers.size}`;
		this.containers.set(reference, container);
		return reference;
	}
	/** Domain readers admit actual roots into the same alias/cycle registry as globals and frames. */
	public describe(value: SuspendedGuestValue): InspectedValue {
		const guest = this.guest!, kind = guest.kind(value), display = guest.formatValue(value);
		if (kind !== SuspendedGuestValueKind.Table && kind !== SuspendedGuestValueKind.Record) return { kind: VALUE_KINDS[kind], display };
		const objectKind = kind === SuspendedGuestValueKind.Record ? 'record' : 'table';
		const identity = valuePayload(value);
		let reference = this.tables.get(identity);
		if (reference === undefined) {
			reference = this.add({ kind: objectKind, value });
			this.tables.set(identity, reference);
		}
		return { kind: objectKind, display, reference };
	}
	public read(reference: string, start: number, count: number) {
		const container = this.containers.get(reference);
		if (container === undefined) throw new Error('Value reference does not belong to this inspection.');
		const guest = this.guest!, entries: InspectedEntry[] = [];
		let total: number;
		if (container.kind === 'globals') {
			if (container.bindings === undefined) container.bindings = Array.from(container.names);
			total = container.bindings.length;
			for (let index = start, end = Math.min(start + count, total); index < end; index++) {
				const [name, bank] = container.bindings[index];
				const value = bank === Blua32GlobalRegisterFile.System ? guest.systemGlobal(name) : guest.global(name);
				entries.push({ key: { kind: 'string', display: name }, value: this.describe(value),
					registerFile: bank === Blua32GlobalRegisterFile.System ? 'system' : 'ordinary' });
			}
		} else if (container.kind === 'table') {
			if (container.entries === undefined) {
				const stored: [SuspendedGuestValue, SuspendedGuestValue][] = [];
				guest.visitTableEntries(container.value, (key, value) => stored.push([key, value]));
				container.entries = stored;
			}
			total = container.entries.length;
			for (let index = start, end = Math.min(start + count, total); index < end; index++) {
				const [key, value] = container.entries[index];
				entries.push({ key: this.describe(key), value: this.describe(value) });
			}
		} else if (container.kind === 'record') {
			if (container.fields === undefined) {
				const fields: [string, SuspendedGuestValue][] = [];
				guest.records.visitFields(valuePayload(container.value), (name, value) => fields.push([name, value]));
				container.fields = fields;
			}
			total = container.fields.length;
			for (let index = start, end = Math.min(start + count, total); index < end; index++) {
				const [name, value] = container.fields[index];
				entries.push({ key: { kind: 'string', display: name }, value: this.describe(value) });
			}
		} else {
			total = container.bindings.length;
			for (let index = start, end = Math.min(start + count, total); index < end; index++) {
				const binding = container.bindings[index];
				entries.push({ key: { kind: 'string', display: binding.name }, definition: binding.definition, isConst: binding.isConst,
					value: binding.kind === 'type' ? { kind: 'type', display: `<struct ${binding.name}>` }
						: binding.kind === 'address' ? { kind: 'address', address: binding.address, display: `0x${binding.address.toString(16).padStart(8, '0')}` }
						: binding.location !== null
						? this.describe(binding.location.kind === 'frame' ? guest.frameValue(container.frame, binding.location.value)
							: guest.readCapture(guest.frameCallable(container.frame), binding.location.index))
						: { kind: 'unavailable', reason: 'no-live-location', display: '<no live location>' } });
			}
		}
		return { inspection: this.id, reference, start, total, entries };
	}
	public dispose(): void { this.containers.clear(); this.tables.clear(); this.guest = undefined; }
}

import { valueTag, valueTagIsLuaFunction, type Value } from '../../../../machine/ts/spec/blua32/value';
import { runtimeLuaFunctionSource, type RuntimeLuaFunctionSource } from '../../../runtime/lua_inspection';
import type { RuntimeInstalledSourceState } from '../../../runtime/sources';
import type { SuspendedGuestSession } from '../../../runtime/suspended_guest';

export type ActorMethod = { readonly name: string; readonly source: RuntimeLuaFunctionSource | undefined };

/** Stored Lua functions resolved through ordinary table inheritance, without calling __index. */
export function readActorMethods(sources: RuntimeInstalledSourceState, guest: SuspendedGuestSession, receiver: Value): ActorMethod[] {
	const methods: ActorMethod[] = [];
	guest.visitTableStringMembers(receiver, (name, value) => {
		if (!valueTagIsLuaFunction(valueTag(value))) return;
		const source = runtimeLuaFunctionSource(sources, guest, value);
		methods.push({ name, source });
	});
	methods.sort((left, right) => left.name.localeCompare(right.name));
	return methods;
}

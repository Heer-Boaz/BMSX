// Reads same-build cartlib component layout in place; each producer names its Studio readers.
import { ValueTag, type Value, valuePayload } from '../../../../machine/ts/spec/blua32/value';
import { isNil } from '../../../../machine/ts/machine/cpu/values/value';
import type { ResourceDomain } from '../../../common/resource';
import { readRuntimeLuaModuleExport } from '../../../runtime/lua_inspection';
import { runtimeComponentIsInstance, runtimeWorldObjects } from '../actor_lab/runtime';
import type { RuntimeInstalledSourceState } from '../../../runtime/sources';
import type { SuspendedGuestSession } from '../../../runtime/suspended_guest';

/** Visit actual World membership at suspension; the guest maintains no inspection index. */
export function visitRuntimeComponents(
	sources: RuntimeInstalledSourceState, guest: SuspendedGuestSession, domain: ResourceDomain,
	modulePath: string, visit: (component: Value) => void,
): boolean {
	const world = readRuntimeLuaModuleExport(sources, guest, domain, 'cartlib/world/world');
	const type = readRuntimeLuaModuleExport(sources, guest, domain, modulePath);
	if (world.kind === 'unavailable' || type.kind === 'unavailable' || isNil(world.value) || isNil(type.value)) return false;
	const tables = guest.cpu.gc.tables;
	const objects = runtimeWorldObjects(sources, guest, domain, world.value);
	if (objects === undefined) return false;
	for (let i = 1, count = tables.length(objects); i <= count; i++) {
		const components = valuePayload(guest.readStringMember(tables.getInteger(objects, i), '_components'));
		for (let j = 1, length = tables.length(components); j <= length; j++) {
			const component = tables.getInteger(components, j);
			// Mirrors world.visit_admitted_components: admitted once on_attach has completed.
			if (guest.isTruthy(guest.readStringMember(component, '_attach_notified'))
				&& runtimeComponentIsInstance(guest, component, type.value)) visit(component);
		}
	}
	return true;
}

/** Reacquire a retained table identity through its World membership. */
export function findRuntimeComponent(
	sources: RuntimeInstalledSourceState, guest: SuspendedGuestSession, domain: ResourceDomain, modulePath: string, hashId: number,
): Value | undefined {
	let result: Value | undefined;
	visitRuntimeComponents(sources, guest, domain, modulePath, component => {
		if (guest.identityScalar(component, ValueTag.Table) === hashId) result = component;
	});
	return result;
}

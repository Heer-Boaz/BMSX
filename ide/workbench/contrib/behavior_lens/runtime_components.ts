import { inspectStockTableBorder } from '../../../../toolchain/ts/firmware/stock_table_border';
// Consumes the same-build cartlib layout in docs/cartlib_inspection_contract.md.
import { ValueTag } from '../../../../machine/ts/machine/cpu/value';
import { observedGuestValue, observedNil, type ObservedValue, observedWord } from '../../../../toolchain/ts/firmware/observed_value';
import type { ResourceDomain } from '../../../common/resource';
import { readRuntimeLuaModuleExport } from '../../../runtime/lua_inspection';
import type { RuntimeInstalledSourceState } from '../../../runtime/sources';
import type { SuspendedGuestSession } from '../../../runtime/suspended_guest';

/** Visit actual World membership at suspension; the guest maintains no inspection index. */
export function visitRuntimeComponents(
	sources: RuntimeInstalledSourceState, guest: SuspendedGuestSession, domain: ResourceDomain,
	modulePath: string, visit: (component: ObservedValue) => void,
): boolean {
	const world = readRuntimeLuaModuleExport(sources, guest, domain, 'cartlib/world/world');
	const registry = readRuntimeLuaModuleExport(sources, guest, domain, 'cartlib/registry');
	const type = readRuntimeLuaModuleExport(sources, guest, domain, modulePath);
	if (world.kind === 'unavailable' || registry.kind === 'unavailable' || type.kind === 'unavailable' || observedNil(world.value) || observedNil(type.value)) return false;
	const tables = guest.tables;
	const admitted = observedWord(guest.readStringMember(registry.value, '_entries_by_id'));
	const objects = observedWord(guest.readStringMember(world.value, '_objects'));
	for (let i = 1, count = inspectStockTableBorder(tables, objects); i <= count; i++) {
		const object = tables.getInteger(objects, i);
		const classes = observedWord(guest.readStringMember(object, '_components_by_class'));
		const bucket = tables.get(classes, observedGuestValue(type.value));
		if (observedNil(bucket)) continue;
		const components = observedWord(bucket);
		for (let j = 1, length = inspectStockTableBorder(tables, components); j <= length; j++) {
			const component = tables.getInteger(components, j);
			if (tables.get(admitted, observedGuestValue(guest.readStringMember(component, 'id'))) === component) visit(component);
		}
	}
	return true;
}

/** Reacquire a retained table identity through its World membership. */
export function findRuntimeComponent(
	sources: RuntimeInstalledSourceState, guest: SuspendedGuestSession, domain: ResourceDomain, modulePath: string, hashId: number,
): ObservedValue | undefined {
	let result: ObservedValue | undefined;
	visitRuntimeComponents(sources, guest, domain, modulePath, component => {
		if (guest.identityScalar(component, ValueTag.Table) === hashId) result = component;
	});
	return result;
}

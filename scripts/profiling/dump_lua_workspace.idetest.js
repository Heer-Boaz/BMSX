// BMSX_LUA_WORKSPACE_DUMP=/tmp/workspace.json npm test -- ide \
//   <cart> scripts/profiling/dump_lua_workspace.idetest.js
await t.waitForCart();
const state = t.sourceState();
const files = new Map();
for (const registry of [
	state.catalog.getContext(state.cartridge.contextId).luaSources,
	state.catalog.getContext(state.systemContextId).luaSources,
]) {
	for (const record of registry.records) {
		if (!files.has(record.source_path)) {
			files.set(record.source_path, { path: record.source_path, source: record.src });
		}
	}
}
globalThis.process.getBuiltinModule('fs').writeFileSync(
	globalThis.process.env.BMSX_LUA_WORKSPACE_DUMP,
	JSON.stringify(Array.from(files.values())),
);

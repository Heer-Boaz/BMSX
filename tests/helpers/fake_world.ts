/**
 * Compiled fake World modules that keep cartlib World's Studio read layout
 * (see the header of cartlib/world/world.lua): admitted membership is the World
 * module's `objects` local, captured by its exported `visit_admitted_components`;
 * the Outliner revisions are the World and spatial-hierarchy storage words.
 * `prelude` declares the guest values that `objects` lists.
 */
export function fakeWorldModules(prelude: string, objects: string, members = '') {
	return [{ path: 'cartlib/world/world', source: `require('cartlib/world/spatial_hierarchy')
bss cartlib_world_objects_revision: word
${prelude}
local objects<const> = ${objects}
local world<const> = {${members}}
function world.visit_admitted_components() return objects end
function world.objects_changed() *cartlib_world_objects_revision = *cartlib_world_objects_revision + 1 end
return world` }, FAKE_SPATIAL_HIERARCHY_MODULE];
}

export const FAKE_SPATIAL_HIERARCHY_MODULE = {
	path: 'cartlib/world/spatial_hierarchy',
	source: 'bss cartlib_spatial_topology_revision: word\nreturn {}',
};

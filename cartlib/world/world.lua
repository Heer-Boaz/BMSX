-- Studio reads this module in place while the guest is suspended (same build,
-- read-only): `objects` through world.visit_admitted_components and the
-- cartlib_world_objects_revision word (ide/workbench/contrib/actor_lab/runtime.ts,
-- world_outliner.ts), `definitions` through world.definition and gameplay_time
-- through world.gameplay_time_ms. Rename them together with those readers.
-- world.lua
-- The cart world: owns all objects, spaces, definitions and structural
-- mutation barriers. There is exactly one; its state is module state.
--
-- DESIGN PRINCIPLES
--
-- 1. SPACES partition the world into independently-updated subsets.
--    The cart world module declares the fixed space topology once.
--    The 'active' space is set with world.set_space(id); retained component and
--    definition views follow that selected space at its structural barrier.
--    Spaces are mutually exclusive world partitions, not render layers.
--    Objects default to the active space at spawn unless they set .space_id.
--
-- 2. SPAWN / DISPOSAL IS THE ONLY WAY TO ADD OR REMOVE OBJECTS.
--    Never add objects to the internal tables directly.
--    world.spawn(definition_id, options) — constructs and admits one object
--    world.mark_for_disposal(obj) — requests the one world-owned removal
--
-- 3. QUERY SCOPE IS EXPLICIT.
--    Systems and long-lived cart queries retain active_*_view() results; the
--    selected space swaps each view's dense backing array at its barrier.
--    Cart-wide identity queries address Registry directly.
--
-- 4. THE MODULE IS THE WORLD.
--    require('cartlib/world/world') and call its functions; there is no world
--    instance to construct, pass or compare.
--
-- 5. STRUCTURAL MUTATIONS COMMIT AT TICK-GROUP BOUNDARIES.
--    Systems iterate retained dense arrays directly; world keeps active
--    membership stable until the current group completes.
--
-- 6. INITIAL CONSTRUCTION PRECEDES GAMEPLAY.
--    Initial spawns publish and bind without activation. start() activates the
--    assembled world and publishes its update runner. Runtime spawns activate
--    at their ordinary batch barrier; clear() does not restart the World.
--
-- 7. GAMEPLAY TIME BELONGS TO THE WORLD SCHEDULE.
--    gameplay time advances once before an admitted gameplay update and
--    remains unchanged while that clock lane is suspended. Cooldown owners can
--    retain absolute gameplay deadlines without ticking every component.

local command_list<const> = require('cartlib/gx/command_list')
local clock<const> = require('cartlib/clock')
local component_work<const> = require('cartlib/world/component_work')
local is_instance<const> = require('cartlib/component/component_class').is_instance
local gx_display<const> = require('cartlib/gx/display')
local gx_gpu<const> = require('cartlib/gx/gpu')
local gx_vram<const> = require('cartlib/gx/vram')
local gp0<const> = require('cartlib/gx/gp0')
local registry<const> = require('cartlib/registry')
local shallow_copy<const> = table.copy
local space<const> = require('cartlib/world/space')
local spatial_hierarchy<const> = require('cartlib/world/spatial_hierarchy')
local system_manager<const> = require('cartlib/world/system_manager')

local clear_color<const> = 0xff000000
local render_command_capacity<const> = 4096
local empty_object_bucket<const> = {}
local empty_spawn_options<const> = {}
local mutation_admission<const> = 0x01
local mutation_component_attach<const> = 0x02
local mutation_object<const> = 0x04
local mutation_component<const> = 0x08
local mutation_component_detach<const> = 0x20
local mutation_active_space<const> = 0x40
local mutation_disposal<const> = 0x80
local mutation_clear<const> = 0x100
local mutation_gameplay_clock<const> = 0x200
local mutation_unload<const> = 0x400
local mutation_reparent<const> = 0x800
local structural_mutation_mask<const> = mutation_admission
	| mutation_component_attach
	| mutation_object
	| mutation_component
	| mutation_component_detach
	| mutation_active_space
	| mutation_gameplay_clock
	| mutation_reparent

bss cartlib_render_commands: word[render_command_capacity]
-- Changes on admission and removal; Studio's Outliner keys its rebuild on it.
bss cartlib_world_objects_revision: word

local world<const> = {}

-- Admitted membership: a dense one-based array, not pending spawns.
local objects<const> = {}
local definitions<const> = {}
local started = false
local spaces<const> = {}
local space_order<const> = {}
local pending_disposals<const> = {}
local pending_disposal_count
local pending_disposal_first
local pending_admissions<const> = {}
local pending_admission_count
local pending_admission_first
local pending_unload_callbacks<const> = {}
local pending_unload_contexts<const> = {}
local pending_unload_count
local pending_unload_first
local pending_objects<const> = {}
local pending_object_count
local pending_components<const> = {}
local pending_component_count
local pending_component_attaches<const> = {}
local pending_component_attach_count
local pending_component_detaches<const> = {}
local pending_component_detach_count
local pending_mutation_mask = 0
local pending_reparent_targets<const> = {}
local pending_reparent_parents<const> = {}
local pending_reparent_modes<const> = {}
local pending_reparent_callbacks<const> = {}
local pending_reparent_contexts<const> = {}
local pending_reparent_count
local pending_reparent_first
local active_definition_views<const> = {}
local active_definition_view_list<const> = {}
local active_component_views_by_class<const> = {}
local active_component_view_list<const> = {}
local active_space_id
local active_space
local pending_space_id
local pending_gameplay_clock_running = true
local initial_space_id
local gameplay_clock_running = true
local gameplay_time = 0
local mutation_barrier_open
local clearing
local update_revision = 0
local executing_tick_group
local mutation_boundary_request
local visual_sequence
local visual_revision = 0
local draw_commands<const> = command_list.new(cartlib_render_commands, render_command_capacity)
-- Retained visual-order-sorted render lane; entries past the count are nil.
local render_visuals<const> = {}
local render_visual_count
local render_visual_revision = -1
local page_size = 0
local draw_page = 0
local display_page
local gameplay_groups
local frame_groups
local gameplay_delta = 0
local frame_delta = 0
local gameplay_rate_numerator
local gameplay_rate_denominator = 1
local gameplay_rate_phase = 0
-- The published update runner; nil until start() assembles the world.
local runner

-- Every queue starts drained; each drain restores this same state.
pending_admission_first, pending_admission_count = 1, 0
pending_disposal_first, pending_disposal_count = 1, 0
pending_unload_first, pending_unload_count = 1, 0
pending_reparent_first, pending_reparent_count = 1, 0
pending_object_count = 0
pending_component_count = 0
pending_component_attach_count = 0
pending_component_detach_count = 0
mutation_barrier_open = false
clearing = false
visual_sequence = 0
render_visual_count = 0

local visual_order_less<const> = function(a, b)
	local a_order<const> = a.order + a.presentation_order
	local b_order<const> = b.order + b.presentation_order
	if a_order ~= b_order then
		return a_order < b_order
	end
	return a._visual_sequence < b._visual_sequence
end

local add_world_object<const> = function(obj)
	local index<const> = #objects + 1
	objects[index] = obj
	obj._world_object_index = index
	*cartlib_world_objects_revision = *cartlib_world_objects_revision + 1
end

local remove_world_object<const> = function(obj)
	local index<const> = obj._world_object_index
	local last_index<const> = #objects
	if index < last_index then
		local moved<const> = objects[last_index]
		objects[index] = moved
		moved._world_object_index = index
	end
	objects[last_index] = nil
	obj._world_object_index = nil
	*cartlib_world_objects_revision = *cartlib_world_objects_revision + 1
end

local add_space<const> = function(space_id)
	local created<const> = space.new(space_id)
	for view_index = 1, #active_definition_view_list do
		created:register_definition(active_definition_view_list[view_index].definition_id)
	end
	for view_index = 1, #active_component_view_list do
		created:register_component_class(active_component_view_list[view_index].component_class)
	end
	spaces[space_id] = created
	space_order[#space_order + 1] = space_id
	component_work.add_space(created)
end

local commit_active_space<const> = function(space_id)
	local selected<const> = spaces[space_id]
	active_space = selected
	for view_index = 1, #active_definition_view_list do
		local view<const> = active_definition_view_list[view_index]
		view.objects = selected:definition_bucket(view.definition_id)
	end
	for view_index = 1, #active_component_view_list do
		local view<const> = active_component_view_list[view_index]
		view.components = selected:component_bucket(view.component_class)
	end
	component_work.select_space(selected)
	visual_revision = visual_revision + 1
end

-- Definitions are registered by prefab.define; World owns their lookup for
-- spawn and Scene planning.
function world.define(definition)
	definitions[definition.definition_id] = definition
end

function world.definition(definition_id)
	return definitions[definition_id]
end

function world.active_space_id()
	return active_space_id
end

-- The space whose retained views are currently bound. It changes only at a
-- structural barrier, after active_space_id().
function world.active_space()
	return active_space
end

function world.gameplay_time_ms()
	return gameplay_time
end

function world.gameplay_clock_running()
	return gameplay_clock_running
end

function world.update_revision()
	return update_revision
end

-- The tick group whose callbacks are executing, or nil between groups.
function world.executing_tick_group()
	return executing_tick_group
end

-- Packed framebuffer page size: width in the low halfword, height in the high.
function world.page_size()
	return page_size
end

-- Gameplay suspension changes only the clock schedule. It does not classify
-- objects, rewrite component state or turn a cinematic into a special pause
-- mode. Frame-clock tick functions continue on each cart-owned world update.
local select_runner

local commit_gameplay_clock<const> = function(running)
	if gameplay_clock_running == running then
		return false
	end
	gameplay_clock_running = running
	if running then
		system_manager.resume_gameplay()
	end
	-- A clock change during construction or the initial activation cascade
	-- retains its state without publishing an executable world prematurely.
	if runner ~= nil then
		select_runner()
	end
	return true
end

-- Every function below that opens the barrier itself commits it again before
-- returning. Calls made while it is open only enqueue.
local open_mutation_barrier<const> = function()
	mutation_barrier_open = true
end

local reconcile_active_object<const> = function(obj)
	local target_space = nil
	if obj._world_object_index ~= nil and obj.active then
		target_space = obj._space
	end
	local current_active_space<const> = obj._active_space
	if current_active_space ~= target_space then
		if current_active_space ~= nil then
			current_active_space:deactivate_object(obj)
		end
		if target_space ~= nil then
			target_space:activate_object(obj)
		end
	end
end

local reconcile_active_component<const> = function(comp)
	local owner<const> = comp.owner
	local target_space = nil
	if comp._attached and comp.enabled and owner._world_object_index ~= nil and owner.active then
		target_space = owner._space
	end
	local component_space<const> = comp._active_space
	if component_space ~= target_space then
		if component_space ~= nil then
			local visual_was_active<const> = comp._active_visual_index ~= nil
			component_work.deactivate_component(comp, component_space)
			component_space:deactivate_component(comp)
			if visual_was_active and component_space == active_space then
				visual_revision = visual_revision + 1
			end
		end
		if target_space ~= nil then
			if comp.is_visual then
				visual_sequence = visual_sequence + 1
			end
			target_space:activate_component(comp, visual_sequence)
			component_work.reconcile_component(comp, target_space)
			if comp._active_visual_index ~= nil and target_space == active_space then
				visual_revision = visual_revision + 1
			end
		end
	elseif target_space ~= nil then
		component_work.reconcile_component(comp, target_space)
		if comp.is_visual
		and target_space:reconcile_component_visual(comp)
		and target_space == active_space then
			visual_revision = visual_revision + 1
		end
	end
end

local reconcile_object_now<const> = function(obj)
	local target_space = nil
	if obj._world_object_index ~= nil then
		target_space = spaces[obj.space_id]
	end
	local current_space<const> = obj._space
	if current_space ~= target_space then
		local current_active_space<const> = obj._active_space
		if current_active_space ~= nil then
			current_active_space:deactivate_object(obj)
		end
		local components<const> = obj._components
		for i = 1, #components do
			local comp<const> = components[i]
			local component_space<const> = comp._active_space
			if component_space ~= nil then
				local visual_was_active<const> = comp._active_visual_index ~= nil
				component_work.deactivate_component(comp, component_space)
				component_space:deactivate_component(comp)
				if visual_was_active and component_space == active_space then
					visual_revision = visual_revision + 1
				end
			end
		end
		obj._space = target_space
	end
	reconcile_active_object(obj)
	local components<const> = obj._components
	for i = 1, #components do
		reconcile_active_component(components[i])
	end
end

local commit_mutation_barrier

function world.configure(world_module)
	local page_1<const>, page_2<const>, configured_page_size<const> = gx_vram.configure(
		world_module.framebuffer_count
	)
	page_size = configured_page_size
	if world_module.framebuffer_count == 1 then
		display_page = nil
		draw_page = page_1
		gx_display.origin(page_1)
		gx_gpu.draw_target(page_1, page_size)
		gx_gpu.clear_color(page_1, page_size, clear_color)
	else
		display_page = page_1
		draw_page = page_2
		gx_display.origin(page_1)
		gx_gpu.draw_target(page_1, page_size)
		gx_gpu.clear_color(page_1, page_size, clear_color)
		gx_gpu.draw_target(page_2, page_size)
		gx_gpu.clear_color(page_2, page_size, clear_color)
	end
	gameplay_delta, frame_delta = clock.configure_tick_intervals(
		world_module.gameplay_interval_vblanks,
		world_module.frame_interval_vblanks
	)
	gameplay_groups, frame_groups = system_manager.configure(world_module.ticks, gameplay_delta, frame_delta)
	local gameplay_clock_rate<const> = world_module.gameplay_clock_rate
	if gameplay_clock_rate == nil then
		gameplay_rate_numerator = nil
	else
		-- Virtual gameplay time accumulates at an exact rational rate while each
		-- admitted simulation step retains the cart's fixed update quantum.
		gameplay_rate_numerator = gameplay_clock_rate.numerator
		gameplay_rate_denominator = gameplay_clock_rate.denominator
		gameplay_rate_phase = gameplay_rate_denominator - 1
	end
	if runner ~= nil then
		select_runner()
	end
	-- Reconfiguration retains existing spaces and their members.
	local configured_spaces<const> = world_module.spaces
	for space_index = 1, #configured_spaces do
		local space_id<const> = configured_spaces[space_index]
		if spaces[space_id] == nil then
			add_space(space_id)
		end
	end
	initial_space_id = configured_spaces[1]
	active_space_id = initial_space_id
	commit_active_space(initial_space_id)
end

-- Construction, publication and binding may complete across several initial
-- Scene batches. Begin gameplay only after the cart has assembled that world.
-- The same barrier retains reentrant births and deaths until the initial
-- activation pass completes; later births use ordinary runtime admission.
function world.start()
	if started then
		return
	end
	started = true
	open_mutation_barrier()
	local count<const> = #objects
	for index = 1, count do
		objects[index]:_activate()
	end
	commit_mutation_barrier()
	select_runner()
end

-- Definition replacement includes inactive owners but not the component
-- currently inside on_attach, before its identity is published. Rebind hooks
-- may add or dispose actors, so visit the original admitted set in order.
function world.visit_admitted_components(component_class, visit)
	local matches<const> = {}
	for object_index = 1, #objects do
		local components<const> = objects[object_index]._components
		for component_index = 1, #components do
			local component<const> = components[component_index]
			if is_instance(component, component_class) and registry:get(component.id) == component then
				matches[#matches + 1] = component
			end
		end
	end
	for index = 1, #matches do
		local component<const> = matches[index]
		if registry:get(component.id) == component then
			visit(component)
		end
	end
end

function world.active_component_view(component_class)
	local view<const> = active_component_views_by_class[component_class]
	if view then
		return view
	end
	local created<const> = {
		component_class = component_class,
		components = empty_object_bucket,
	}
	active_component_views_by_class[component_class] = created
	active_component_view_list[#active_component_view_list + 1] = created
	for space_index = 1, #space_order do
		spaces[space_order[space_index]]:register_component_class(component_class)
	end
	if active_space ~= nil then
		created.components = active_space:component_bucket(component_class)
	end
	return created
end

-- Clock changes requested from scheduled work commit at its tick-group
-- barrier. The runner then stops before executing work selected by
-- the schedule it just displaced.
function world.set_gameplay_clock_running(running)
	if mutation_barrier_open then
		pending_gameplay_clock_running = running
		pending_mutation_mask = pending_mutation_mask | mutation_gameplay_clock
		return
	end
	commit_gameplay_clock(running)
end

-- Systems bind active definition views once at configuration time.
-- The world swaps the retained bucket only when the active space commits.
function world.active_definition_view(definition_id)
	local view<const> = active_definition_views[definition_id]
	if view then
		return view
	end
	local created<const> = {
		definition_id = definition_id,
		objects = empty_object_bucket,
	}
	active_definition_views[definition_id] = created
	active_definition_view_list[#active_definition_view_list + 1] = created
	for space_index = 1, #space_order do
		spaces[space_order[space_index]]:register_definition(definition_id)
	end
	if active_space ~= nil then
		created.objects = active_space:definition_bucket(definition_id)
	end
	return created
end

-- The semantic active-space value changes immediately. Retained membership
-- views switch only at the current tick-group barrier.
function world.set_space(space_id)
	if active_space_id == space_id then
		return space_id
	end
	active_space_id = space_id
	if mutation_barrier_open then
		pending_space_id = space_id
		pending_mutation_mask = pending_mutation_mask | mutation_active_space
	else
		commit_active_space(space_id)
	end
	return space_id
end

-- Keep active_objects stable for the whole tick group. Structural mutations
-- are deferred to the tick-group boundary so gameplay systems can iterate the dense
-- active list directly instead of relying on reverse-loop/remove workarounds.
function world.reconcile_object(obj)
	if mutation_barrier_open then
		if obj._object_reconcile_pending then
			return
		end
		local index<const> = pending_object_count + 1
		pending_object_count = index
		pending_objects[index] = obj
		obj._object_reconcile_pending = true
		pending_mutation_mask = pending_mutation_mask | mutation_object
	else
		reconcile_object_now(obj)
	end
end

function world.set_object_space(obj, space_id)
	if obj.space_id == space_id then
		return space_id
	end
	obj.space_id = space_id
	world.reconcile_object(obj)
	return space_id
end

function world.reconcile_component(comp)
	if mutation_barrier_open then
		if comp._component_reconcile_pending then
			return
		end
		local index<const> = pending_component_count + 1
		pending_component_count = index
		pending_components[index] = comp
		comp._component_reconcile_pending = true
		pending_mutation_mask = pending_mutation_mask | mutation_component
	else
		reconcile_active_component(comp)
	end
end

local commit_component_attach<const> = function(comp)
	local owner<const> = comp.owner
	comp._attach_pending = nil
	owner:_attach_component(comp)
	if comp.id == nil then
		comp.id = registry:next_id()
	end
	registry:register(comp)
	reconcile_active_component(comp)
	if comp._attached and owner._bound and not owner.marked_for_disposal then
		comp:_bind()
	end
	if comp._attached and owner.active and not owner.marked_for_disposal then
		comp:on_activate()
	end
end

function world.attach_component(comp)
	local own_barrier<const> = not mutation_barrier_open
	if own_barrier then
		open_mutation_barrier()
	end
	comp._attach_pending = true
	local index<const> = pending_component_attach_count + 1
	pending_component_attach_count = index
	pending_component_attaches[index] = comp
	pending_mutation_mask = pending_mutation_mask | mutation_component_attach
	if own_barrier then
		commit_mutation_barrier()
	end
	return comp
end

local commit_component_detach<const> = function(comp)
	reconcile_active_component(comp)
	comp.owner:_detach_component(comp)
	registry:deregister(comp)
end

function world.detach_component(comp)
	if comp._attach_pending then
		comp._attach_pending = nil
		return
	end
	local own_barrier<const> = not mutation_barrier_open
	if own_barrier then
		open_mutation_barrier()
	end
	local index<const> = pending_component_detach_count + 1
	pending_component_detach_count = index
	pending_component_detaches[index] = comp
	pending_mutation_mask = pending_mutation_mask | mutation_component_detach
	if own_barrier then
		commit_mutation_barrier()
	end
end

local flush_component_attaches<const> = function()
	local index = 1
	while index <= pending_component_attach_count do
		local comp<const> = pending_component_attaches[index]
		pending_component_attaches[index] = nil
		if comp._attach_pending then
			commit_component_attach(comp)
		end
		index = index + 1
	end
	pending_component_attach_count = 0
end

local flush_component_detaches<const> = function()
	local index = 1
	while index <= pending_component_detach_count do
		local comp<const> = pending_component_detaches[index]
		pending_component_detaches[index] = nil
		commit_component_detach(comp)
		index = index + 1
	end
	pending_component_detach_count = 0
end

local flush_components<const> = function()
	local index = 1
	while index <= pending_component_count do
		local comp<const> = pending_components[index]
		pending_components[index] = nil
		comp._component_reconcile_pending = nil
		reconcile_active_component(comp)
		index = index + 1
	end
	pending_component_count = 0
end

local flush_objects<const> = function()
	local index = 1
	while index <= pending_object_count do
		local obj<const> = pending_objects[index]
		pending_objects[index] = nil
		obj._object_reconcile_pending = nil
		reconcile_object_now(obj)
		index = index + 1
	end
	pending_object_count = 0
end

function world.visual_order_changed()
	visual_revision = visual_revision + 1
end

local commit_spawn<const> = function(obj)
	registry:register(obj)
	local components<const> = obj._components
	for i = 1, #components do
		local comp<const> = components[i]
		if comp.id == nil then
			comp.id = registry:next_id()
		end
		registry:register(comp)
	end
	add_world_object(obj)
	reconcile_object_now(obj)
end

local flush_admissions<const> = function()
	local first<const> = pending_admission_first
	local last<const> = pending_admission_count
	-- A pending descendant of a terminal parent has never been a live child
	-- eligible for keep-world detachment. Parent-first batches propagate that
	-- cancellation before publishing any identity.
	for index = first, last do
		local obj<const> = pending_admissions[index]
		local parent<const> = obj._in_hierarchy and obj.parent
		if parent ~= nil and parent.marked_for_disposal then
			world.mark_for_disposal(obj)
		end
	end
	-- Keep this span retained through all lifecycle phases. Reentrant spawns
	-- append their constructed shells for the next batch at this same barrier.
	for index = first, last do
		local obj<const> = pending_admissions[index]
		if not obj.marked_for_disposal then
			commit_spawn(obj)
		end
	end
	for index = first, last do
		local obj<const> = pending_admissions[index]
		if not obj.marked_for_disposal then
			obj:onspawn()
		end
	end
	for index = first, last do
		local obj<const> = pending_admissions[index]
		if not obj.marked_for_disposal then
			obj:_bind()
		end
	end
	if started then
		for index = first, last do
			local obj<const> = pending_admissions[index]
			if not obj.marked_for_disposal then
				obj:_activate()
			end
		end
	end
	for index = first, last do
		local obj<const> = pending_admissions[index]
		pending_admissions[index] = nil
		pending_admission_first = index + 1
		obj._construction_definition = nil
	end
	if pending_admission_count == last then
		pending_admission_count = 0
		pending_admission_first = 1
	else
		pending_admission_first = last + 1
	end
end

-- Allocate the final object identity and all common metadata before entering
-- any initializer, component factory or constructor. Inputs are consumed here;
-- every hook receives only this final owner, with its effective fields and pose.
local prepare_spawn<const> = function(definition, options, pose, pose_input, overrides)
	local obj<const> = setmetatable(shallow_copy(definition.defaults), definition.instance_metatable)
	local placement_fields<const> = definition.placement_fields
	for key, value in pairs(options) do
		if not placement_fields[key] then
			obj[key] = value
		end
	end
	if overrides ~= nil then
		for key, value in pairs(overrides) do
			if not placement_fields[key] then
				obj[key] = value
			end
		end
	end
	local compile_pose<const> = definition.compile_pose
	if compile_pose ~= nil and not compile_pose(obj, pose, pose_input) then
		error('construction placement cannot preserve unspecified rotation or skew: ' .. definition.definition_id)
	end
	obj.definition_id = definition.definition_id
	obj.id = obj.id or registry:next_id()
	obj.space_id = obj.space_id or active_space_id
	obj:_initialize()
	obj._construction_definition = definition
	return obj
end

-- All final shells and inverse-dependent placement are prepared before World
-- publishes graph/Scene membership or opens a new structural barrier.
local admit_spawn<const> = function(obj, scene, member_id)
	local initialize_transform<const> = obj._construction_definition.initialize_transform
	if initialize_transform ~= nil then initialize_transform(obj) end
	if scene ~= nil then
		obj.scene = scene
		scene:_attach(obj, member_id)
	end
	local index<const> = pending_admission_count + 1
	pending_admission_count = index
	pending_admissions[index] = obj
	pending_mutation_mask = pending_mutation_mask | mutation_admission
	-- Clear closes this structural generation. Teardown may request a birth,
	-- but it cannot restart gameplay in the generation being dismantled.
	if clearing then
		world.mark_for_disposal(obj)
	end
	return obj
end

local construct_spawn<const> = function(obj)
	if obj.marked_for_disposal then
		return
	end
	local definition<const> = obj._construction_definition
	if obj._in_hierarchy then
		spatial_hierarchy.resolve(obj)
	end
	local initialize<const> = definition.initialize
	local component_factories<const> = definition.components
	local ctor<const> = definition.ctor
	if initialize ~= nil then
		initialize(obj)
	end
	if obj.marked_for_disposal then
		return
	end
	for index = 1, #component_factories do
		local component<const> = component_factories[index](obj)
		-- A factory may close the Scene. Its returned component still belongs
		-- to this shell and is torn down through the common disposal path.
		obj:add_component(component)
		if obj.marked_for_disposal then
			return
		end
	end
	if ctor ~= nil then
		ctor(obj)
	end
	obj._constructed = true
	obj._construction_definition = nil
end

-- Retained Scene rows call this concrete definition boundary without
-- re-resolving an identifier.
function world.spawn_definition(definition, options, pose, pose_input, parent, scene, member_id, overrides)
	if scene ~= nil then
		assert(not scene.closed, 'cannot spawn into an unloaded scene')
		if member_id ~= nil and scene.members[member_id] ~= nil then
			error('scene member already instantiated: ' .. member_id)
		end
	end
	if parent ~= nil then
		if not parent._in_hierarchy or parent.marked_for_disposal then
			error('spatial construction parent is not live')
		end
		if parent._family ~= definition.transform_family then
			error('incompatible spatial construction parent')
		end
	end
	local obj<const> = prepare_spawn(definition, options, pose, pose_input, overrides)
	local own_barrier<const> = not mutation_barrier_open
	if own_barrier then
		open_mutation_barrier()
	end
	admit_spawn(obj, scene, member_id)
	if parent ~= nil then
		spatial_hierarchy.attach_local(obj, parent)
	end
	construct_spawn(obj)
	if own_barrier then
		commit_mutation_barrier()
	end
	return obj
end

-- Procedural requests resolve the definition once.
-- Options may be omitted. Inputs remain caller-owned; hooks consume owner fields.
function world.spawn(definition_id, options, scene)
	if options == nil then
		options = empty_spawn_options
	end
	local definition<const> = definitions[definition_id]
	return world.spawn_definition(definition, options, definition, options, options.parent, scene)
end

function world.spawn_members(scene, members, selected, overrides)
	assert(not scene.closed, 'cannot spawn into an unloaded scene')
	for index = 1, #members do
		local member<const> = members[index]
		if scene.members[member.member_id] ~= nil then
			error('scene member already instantiated: ' .. member.member_id)
		end
	end
	for index = 1, #members do
		local member<const> = members[index]
		local parent_index<const> = member.parent_index
		if parent_index ~= nil and not selected[parent_index] then
			local parent<const> = scene._members_by_index[parent_index]
			if parent == nil or parent.marked_for_disposal or not parent._in_hierarchy then
				error('required spatial parent is not live or selected: ' .. member.member_id)
			end
		end
	end
	local prepared<const> = {}
	for index = 1, #members do
		local member<const> = members[index]
		local member_overrides<const> = overrides and overrides[member.member_id]
		prepared[index] = prepare_spawn(member.definition, member.options, member, member_overrides, member_overrides)
	end
	local own_barrier<const> = not mutation_barrier_open
	if own_barrier then open_mutation_barrier() end
	local first<const> = pending_admission_count + 1
	for index = 1, #members do
		admit_spawn(prepared[index], scene, members[index].member_id)
	end
	local last<const> = pending_admission_count
	local by_index<const> = scene._members_by_index
	for index = 1, #members do
		local member<const> = members[index]
		if member.parent_index ~= nil then
			spatial_hierarchy.attach_local(by_index[member.index], by_index[member.parent_index])
		end
	end
	-- Every shell's authored pose is available before the first user hook.
	for index = first, last do
		local obj<const> = pending_admissions[index]
		if obj._in_hierarchy then
			spatial_hierarchy.resolve(obj)
		end
	end
	for index = first, last do
		local obj<const> = pending_admissions[index]
		local parent<const> = obj._in_hierarchy and obj.parent
		if parent ~= nil and parent.marked_for_disposal then
			world.mark_for_disposal(obj)
		end
		construct_spawn(obj)
	end
	if own_barrier then
		commit_mutation_barrier()
	end
	return scene
end

local commit_disposal<const> = function(obj)
	local components<const> = obj._components
	if obj._world_object_index ~= nil then
		for i = 1, #components do
			reconcile_active_component(components[i])
		end
		reconcile_active_object(obj)

		for i = 1, #components do
			registry:deregister(components[i])
		end
		registry:deregister(obj)
		obj._space = nil
		remove_world_object(obj)
	end

	if obj._constructed then
		obj:ondespawn()
	end
	obj:_dispose()
	if obj.scene ~= nil then
		obj.scene:_detach(obj)
	end
end

-- world.mark_for_disposal(obj)
--   Requests the object's terminal lifecycle transition. During a tick group
--   the command commits at the group barrier; outside one it commits directly
--   through the same operation.
function world.mark_for_disposal(obj)
	if obj.marked_for_disposal then
		return
	end
	obj.marked_for_disposal = true
	obj.active = false
	local own_barrier<const> = not mutation_barrier_open
	if own_barrier then
		open_mutation_barrier()
	end
	local pending_count<const> = pending_disposal_count + 1
	pending_disposal_count = pending_count
	pending_disposals[pending_count] = obj
	pending_mutation_mask = pending_mutation_mask | mutation_disposal
	if own_barrier then
		commit_mutation_barrier()
	end
end

local flush_disposals<const> = function()
	local first<const> = pending_disposal_first
	local last<const> = pending_disposal_count
	-- Establish the complete retirement set before deriving any surviving pose.
	for index = first, last do
		local obj<const> = pending_disposals[index]
		if obj._in_hierarchy then
			obj._retiring = true
		end
	end
	for index = first, last do
		local obj<const> = pending_disposals[index]
		if obj._in_hierarchy then
			spatial_hierarchy.resolve(obj)
			spatial_hierarchy.materialize_surviving_children(obj)
		end
	end
	for index = first, last do
		local obj<const> = pending_disposals[index]
		if obj._in_hierarchy then
			spatial_hierarchy.detach_surviving_children(obj)
		end
	end
	for index = first, last do
		local obj<const> = pending_disposals[index]
		if obj._in_hierarchy then
			spatial_hierarchy.retire(obj)
		end
	end
	-- All topology is retired before hooks can append another removal batch.
	for index = first, last do
		local obj<const> = pending_disposals[index]
		pending_disposals[index] = nil
		commit_disposal(obj)
	end
	if pending_disposal_count == last then
		pending_disposal_first = 1
		pending_disposal_count = 0
	else
		pending_disposal_first = last + 1
	end
end

-- Capture one explicit spatial subtree. Normal single-object/Scene/Space
-- removal deliberately does not inherit this destruction policy.
function world.dispose_spatial_subtree(root)
	if not root._in_hierarchy then
		error('spatial subtree is not live')
	end
	local own_barrier<const> = not mutation_barrier_open
	if own_barrier then
		open_mutation_barrier()
	end
	local node = root
	while true do
		world.mark_for_disposal(node)
		if node._first_child ~= nil then
			node = node._first_child
		else
			while node ~= root and node._next_sibling == nil do
				node = node.parent
			end
			if node == root then
				break
			end
			node = node._next_sibling
		end
	end
	if own_barrier then
		commit_mutation_barrier()
	end
end

-- Completion reports the committed topology, not acceptance into the queue.
-- The queue retains concrete instances and caller bindings, never a name to
-- resolve again after destruction or a command/promise object per request.
-- The callback receives (context, result) with a spatial_hierarchy result code.
function world.reparent(target, parent, keep_world, on_completed, context)
	local own_barrier<const> = not mutation_barrier_open
	if own_barrier then
		open_mutation_barrier()
	end
	local index<const> = pending_reparent_count + 1
	pending_reparent_count = index
	pending_reparent_targets[index] = target
	pending_reparent_parents[index] = parent
	pending_reparent_modes[index] = keep_world
	pending_reparent_callbacks[index] = on_completed
	pending_reparent_contexts[index] = context
	pending_mutation_mask = pending_mutation_mask | mutation_reparent
	if own_barrier then
		commit_mutation_barrier()
	end
end

local flush_reparents<const> = function()
	local first<const> = pending_reparent_first
	local last<const> = pending_reparent_count
	for index = first, last do
		local target<const> = pending_reparent_targets[index]
		local parent<const> = pending_reparent_parents[index]
		local result
		if clearing
		or target.marked_for_disposal
		or (parent ~= nil and parent.marked_for_disposal) then
			result = spatial_hierarchy.retired_target
		elseif not target._in_hierarchy then
			result = spatial_hierarchy.invalid_relationship
		else
			result = spatial_hierarchy.reparent(target, parent, pending_reparent_modes[index])
		end
		local callback<const> = pending_reparent_callbacks[index]
		local context<const> = pending_reparent_contexts[index]
		pending_reparent_targets[index] = nil
		pending_reparent_parents[index] = nil
		pending_reparent_modes[index] = nil
		pending_reparent_callbacks[index] = nil
		pending_reparent_contexts[index] = nil
		pending_reparent_first = index + 1
		if callback ~= nil then callback(context, result) end
	end
	if pending_reparent_count == last then
		pending_reparent_first = 1
		pending_reparent_count = 0
	else
		pending_reparent_first = last + 1
	end
end

-- An external mutation must rendezvous with the running World, even when the
-- CPU was suspended outside a tick/render function. The requester waits for
-- this receipt, then resolves its live targets afresh. No guest call or actor
-- reference is retained here; cancelling the requester cannot leave an edit
-- queued for a later frame.
function world.request_mutation_boundary()
	-- Concurrent waiters share one rendezvous. Publishing one receipt is also
	-- atomic to a debugger: no unfinished queue traversal survives admission.
	local pending<const> = mutation_boundary_request
	if pending ~= nil then
		return pending
	end
	local receipt<const> = { reached = false }
	mutation_boundary_request = receipt
	return receipt
end

-- Only the scheduled update/render owner publishes a boundary. A nested scene
-- unload may commit disposals too, but its caller still owns live iteration
-- state. Publish after all lifecycle hooks and render submission have returned.
local publish_mutation_boundary<const> = function()
	local receipt<const> = mutation_boundary_request
	if receipt ~= nil then
		mutation_boundary_request = nil
		receipt.reached = true
	end
end

local flush_structural_mutations<const> = function()
	-- Lifecycle hooks may enqueue an earlier mutation kind while a later kind
	-- commits. Claim each kind before applying it and drain the whole cascade at
	-- this barrier so no Registry or space index remains stale for another group.
	local schedule_changed = false
	repeat
		if (pending_mutation_mask & mutation_admission) ~= 0 then
			pending_mutation_mask = pending_mutation_mask - mutation_admission
			flush_admissions()
		end
		if (pending_mutation_mask & mutation_reparent) ~= 0 then
			pending_mutation_mask = pending_mutation_mask - mutation_reparent
			flush_reparents()
		end
		if (pending_mutation_mask & mutation_object) ~= 0 then
			pending_mutation_mask = pending_mutation_mask - mutation_object
			flush_objects()
		end
		if (pending_mutation_mask & mutation_component) ~= 0 then
			pending_mutation_mask = pending_mutation_mask - mutation_component
			flush_components()
		end
		if (pending_mutation_mask & mutation_component_detach) ~= 0 then
			pending_mutation_mask = pending_mutation_mask - mutation_component_detach
			flush_component_detaches()
		end
		if (pending_mutation_mask & mutation_component_attach) ~= 0 then
			pending_mutation_mask = pending_mutation_mask - mutation_component_attach
			flush_component_attaches()
		end
		if (pending_mutation_mask & mutation_active_space) ~= 0 then
			pending_mutation_mask = pending_mutation_mask - mutation_active_space
			local space_id<const> = pending_space_id
			pending_space_id = nil
			commit_active_space(space_id)
		end
		if (pending_mutation_mask & mutation_gameplay_clock) ~= 0 then
			pending_mutation_mask = pending_mutation_mask - mutation_gameplay_clock
			if commit_gameplay_clock(pending_gameplay_clock_running) then
				schedule_changed = true
			end
		end
	until (pending_mutation_mask & structural_mutation_mask) == 0
	return schedule_changed
end

local commit_clear

commit_mutation_barrier = function()
	local schedule_changed = false
	-- Keep the same scope open through teardown and completion callbacks too.
	-- They can append any mutation kind without recursively committing a
	-- partially published batch or losing an earlier kind to a later flush.
	while pending_mutation_mask ~= 0 do
		if (pending_mutation_mask & structural_mutation_mask) ~= 0 then
			if flush_structural_mutations() then
				schedule_changed = true
			end
		end
		if (pending_mutation_mask & mutation_disposal) ~= 0 then
			pending_mutation_mask = pending_mutation_mask - mutation_disposal
			flush_disposals()
		end
		-- Retire a stale render snapshot before unload completion can construct
		-- its replacement scene. Keep the revision stale for the next draw.
		if render_visual_revision ~= visual_revision then
			for index = 1, render_visual_count do
				render_visuals[index] = nil
			end
			render_visual_count = 0
		end
		if (pending_mutation_mask & mutation_clear) ~= 0 then
			pending_mutation_mask = pending_mutation_mask - mutation_clear
			commit_clear()
			schedule_changed = true
		elseif pending_mutation_mask == mutation_unload then
			local index<const> = pending_unload_first
			local callback<const> = pending_unload_callbacks[index]
			local context<const> = pending_unload_contexts[index]
			pending_unload_callbacks[index] = nil
			pending_unload_contexts[index] = nil
			if index == pending_unload_count then
				pending_unload_first = 1
				pending_unload_count = 0
				pending_mutation_mask = pending_mutation_mask - mutation_unload
			else
				pending_unload_first = index + 1
			end
			callback(context)
		end
	end
	mutation_barrier_open = false
	clearing = false
	return schedule_changed
end

-- Each group is { tick group id, last call index, callback, delta, ... }.
-- A committed clock or clear change stops the runner before it executes work
-- selected by the schedule it just displaced.
local run_groups<const> = function(groups, delta)
	update_revision = update_revision + 1
	gameplay_time = gameplay_time + delta
	for index = 1, #groups do
		local calls<const> = groups[index]
		executing_tick_group = calls[1]
		mutation_barrier_open = true
		for cursor = 3, calls[2], 2 do
			calls[cursor](calls[cursor + 1])
		end
		if commit_mutation_barrier() then break end
	end
	executing_tick_group = nil
	publish_mutation_boundary()
end

local run_gameplay<const> = function()
	run_groups(gameplay_groups, gameplay_delta)
end

local run_frame<const> = function()
	run_groups(frame_groups, 0)
end

-- Frame work remains admitted on every world update. Pausing bypasses this
-- runner, which also freezes its accumulated phase.
local run_gameplay_at_rate<const> = function()
	local phase<const> = gameplay_rate_phase + gameplay_rate_numerator
	if phase >= gameplay_rate_denominator then
		gameplay_rate_phase = phase - gameplay_rate_denominator
		return run_gameplay()
	end
	gameplay_rate_phase = phase
	return run_frame()
end

select_runner = function()
	if not gameplay_clock_running then
		runner = run_frame
	elseif gameplay_rate_numerator == nil then
		runner = run_gameplay
	else
		runner = run_gameplay_at_rate
	end
end

function world.update()
	return runner()
end

local rebuild_render_visuals<const> = function()
	local revision<const> = visual_revision
	if revision == render_visual_revision then
		return
	end

	local active_visuals<const> = active_space:active_visuals()
	local visual_count<const> = #active_visuals
	for i = 1, visual_count do
		render_visuals[i] = active_visuals[i]
	end
	for i = visual_count + 1, render_visual_count do
		render_visuals[i] = nil
	end
	table.sort(render_visuals, visual_order_less)
	render_visual_count = visual_count
	render_visual_revision = revision
end

local build_render_commands<const> = function(target_page)
	command_list.begin(draw_commands, gp0.draw_mode_blend_half, target_page)
	draw_commands:clear(target_page, page_size, clear_color)
	rebuild_render_visuals()
	for i = 1, render_visual_count do
		local visual<const> = render_visuals[i]
		if visual.owner.visible and visual.visible then
			visual:draw(draw_commands)
		end
	end
end

function world.render()
	open_mutation_barrier()
	local target_page<const> = draw_page
	build_render_commands(target_page)
	if display_page == nil then
		command_list.submit(draw_commands)
	else
		command_list.submit_fenced(draw_commands)
		gx_display.origin(target_page)
		draw_page = display_page
		display_page = target_page
		gx_gpu.draw_target(draw_page, page_size)
	end
	commit_mutation_barrier()
	publish_mutation_boundary()
end

-- Removes every object owned by one space through the normal structural
-- disposal boundary. Space teardown is a lifecycle operation, not an active
-- query: inactive objects and admissions from the current tick group belong to
-- the same teardown.
function world.clear_space(space_id)
	local own_barrier<const> = not mutation_barrier_open
	if own_barrier then
		open_mutation_barrier()
	end
	for index = #objects, 1, -1 do
		local obj<const> = objects[index]
		if obj.space_id == space_id then
			world.mark_for_disposal(obj)
		end
	end
	for index = pending_admission_first, pending_admission_count do
		local obj<const> = pending_admissions[index]
		if obj.space_id == space_id then
			world.mark_for_disposal(obj)
		end
	end
	if own_barrier then
		commit_mutation_barrier()
	end
end

local after_disposals<const> = function(on_unloaded, context)
	local own_barrier<const> = not mutation_barrier_open
	if own_barrier then
		open_mutation_barrier()
	end
	local count<const> = pending_unload_count + 1
	pending_unload_count = count
	pending_unload_callbacks[count] = on_unloaded
	pending_unload_contexts[count] = context
	pending_mutation_mask = pending_mutation_mask | mutation_unload
	if own_barrier then
		commit_mutation_barrier()
	end
end

-- Unloads one space and invokes its retained completion only after every
-- disposal from the current structural scope has committed. Scene owners use
-- this boundary to construct the incoming scene without retaining both object
-- graphs at once.
function world.unload_space(space_id, on_unloaded, context)
	local own_barrier<const> = not mutation_barrier_open
	if own_barrier then
		open_mutation_barrier()
	end
	world.clear_space(space_id)
	after_disposals(on_unloaded, context)
	if own_barrier then
		commit_mutation_barrier()
	end
end

-- Scene ownership is opt-in and independent of the selected update space.
-- Its dense list includes inactive objects and pending admissions.
function world.unload_objects(unloaded, on_unloaded, context)
	local own_barrier<const> = not mutation_barrier_open
	if own_barrier then
		open_mutation_barrier()
	end
	-- Queue the whole group before ondespawn hooks run: an encounter's teardown
	-- may also dispose siblings and mutate this dense membership list.
	-- Return from object traversal before unload completion can admit a new
	-- scene, so its temporary object references do not retain the retired one.
	for index = #unloaded, 1, -1 do
		world.mark_for_disposal(unloaded[index])
	end
	if on_unloaded ~= nil then
		after_disposals(on_unloaded, context)
	end
	if own_barrier then
		commit_mutation_barrier()
	end
end

commit_clear = function()
	for index = pending_unload_first, pending_unload_count do
		pending_unload_callbacks[index] = nil
		pending_unload_contexts[index] = nil
	end
	pending_unload_first = 1
	pending_unload_count = 0
	pending_mutation_mask = pending_mutation_mask & ~mutation_unload
	if #objects > 0 or pending_admission_count > 0 then
		for index = #objects, 1, -1 do
			world.mark_for_disposal(objects[index])
		end
		for index = pending_admission_first, pending_admission_count do
			world.mark_for_disposal(pending_admissions[index])
		end
		pending_mutation_mask = pending_mutation_mask | mutation_clear
		return
	end
	commit_gameplay_clock(true)
	visual_sequence = 0
	system_manager.reset()
	world.set_space(initial_space_id)
end

function world.clear()
	local own_barrier<const> = not mutation_barrier_open
	if own_barrier then
		open_mutation_barrier()
	end
	clearing = true
	for index = #objects, 1, -1 do
		world.mark_for_disposal(objects[index])
	end
	for index = pending_admission_first, pending_admission_count do
		world.mark_for_disposal(pending_admissions[index])
	end
	pending_mutation_mask = pending_mutation_mask | mutation_clear
	if own_barrier then
		commit_mutation_barrier()
	end
end

return world

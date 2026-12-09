local component_class_chain<const> = require('cartlib/component/component_class').chain
local dense_set<const> = require('cartlib/util/dense_set')
local program_batch_set<const> = require('cartlib/util/program_batch_set')

local component_work<const> = {}
local empty_components<const> = {}
local interests_by_class<const> = {}
local views<const> = {}
-- World publishes each configured Space here once, then selects one of them.
local spaces<const> = {}
local selected_space

-- Systems own the requested class, lane mask and optional program identity.
-- Structural changes visit only interests in the component's class chain.
-- Each requested view retains one bucket per Space; there is no additional
-- unfiltered roster, frame-time classification or frame-time allocation.
-- Program buckets retain dense-set order. Their swap-removal repair can walk
-- the affected run; it never regroups the lane during execution.
-- A program selector is pure and its result is fixed for an admission lifetime.
-- Rebinding retires the old membership before changing the binding, then admits
-- the new one at a structural boundary; execution never polls program keys.

local bind_bucket<const> = function(view, bucket)
	view.components = bucket.items
	view.program_ends = bucket.program_ends
	view.programs = bucket.programs
end

local hydrate_component<const> = function(view, component)
	if (component._tick_clocks & view.clock_source) ~= 0 then
		view._add(view._buckets[component._active_space], component)
	end
end

function component_work.active_view(component_class, clock_source, program_key)
	local interests = interests_by_class[component_class]
	if interests ~= nil then
		for index = 1, #interests do
			local view<const> = interests[index]
			if view.clock_source == clock_source and view.program_key == program_key then
				return view
			end
		end
	else
		interests = {}
		interests_by_class[component_class] = interests
	end

	local view<const> = {
		component_class = component_class,
		clock_source = clock_source,
		program_key = program_key,
		components = empty_components,
		_buckets = {},
		_create = program_key ~= nil and program_batch_set.new or dense_set.new,
		_add = program_key ~= nil and program_batch_set.add or dense_set.add,
		_remove = program_key ~= nil and program_batch_set.remove or dense_set.remove,
	}
	interests[#interests + 1] = view
	views[#views + 1] = view

	-- A late request borrows the Space's existing class membership order.
	-- Hydration does not cause a second unfiltered class index to be retained.
	for index = 1, #spaces do
		local space<const> = spaces[index]
		view._buckets[space] = view._create(program_key)
		space:visit_active_components(component_class, hydrate_component, view)
	end
	if selected_space ~= nil then
		bind_bucket(view, view._buckets[selected_space])
	end
	return view
end

function component_work.add_space(space)
	-- World publishes a newly created, empty Space before registering it here.
	spaces[#spaces + 1] = space
	for index = 1, #views do
		local view<const> = views[index]
		view._buckets[space] = view._create(view.program_key)
	end
end

function component_work.select_space(space)
	selected_space = space
	for index = 1, #views do
		local view<const> = views[index]
		bind_bucket(view, view._buckets[space])
	end
end

function component_work.reconcile_component(component, space)
	local classes<const> = component_class_chain(getmetatable(component))
	local clocks<const> = component._tick_clocks
	for class_index = 1, #classes do
		local interests<const> = interests_by_class[classes[class_index]]
		if interests ~= nil then
			for index = 1, #interests do
				local view<const> = interests[index]
				local bucket<const> = view._buckets[space]
				local included<const> = bucket.indices[component] ~= nil
				if (clocks & view.clock_source) ~= 0 then
					if not included then view._add(bucket, component) end
				elseif included then
					view._remove(bucket, component)
				end
			end
		end
	end
end

function component_work.deactivate_component(component, space)
	local classes<const> = component_class_chain(getmetatable(component))
	for class_index = 1, #classes do
		local interests<const> = interests_by_class[classes[class_index]]
		if interests ~= nil then
			for index = 1, #interests do
				local view<const> = interests[index]
				local bucket<const> = view._buckets[space]
				if bucket.indices[component] ~= nil then view._remove(bucket, component) end
			end
		end
	end
end

return component_work

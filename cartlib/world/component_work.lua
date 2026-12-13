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
-- Class-only and clock-filtered views own storage only in spaces that
-- admitted a match. Keep used capacity when the last member leaves.
-- Program buckets retain dense-set order. Their swap-removal repair can walk
-- the affected run; it never regroups the lane during execution.
-- A program selector is pure and its result is fixed for an admission lifetime.
-- Rebinding retires the old membership before changing the binding, then admits
-- the new one at a structural boundary; execution never polls program keys.

local bind_bucket<const> = function(view, bucket)
	if bucket == nil then
		view.components = empty_components
		view.program_ends = nil
		view.programs = nil
	else
		view.components = bucket.items
		view.program_ends = bucket.program_ends
		view.programs = bucket.programs
	end
end

local admit<const> = function(view, space, component, bucket)
	if bucket == nil then
		bucket = view._create(view.program_key)
		view._buckets[space] = bucket
		if space == selected_space then bind_bucket(view, bucket) end
	end
	view._add(bucket, component)
end

local hydrate_component<const> = function(view, component)
	if view.clock_source == nil or (component._tick_clocks & view.clock_source) ~= 0 then
		local space<const> = component.owner._space
		admit(view, space, component, view._buckets[space])
	end
end

function component_work.active_view(component_class, clock_source, program_key)
	local unfiltered
	local interests = interests_by_class[component_class]
	if interests ~= nil then
		for index = 1, #interests do
			local view<const> = interests[index]
			if view.clock_source == nil then unfiltered = view end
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

	-- Late clock views inherit the class view's swap-removal order.
	for index = 1, #spaces do
		local space<const> = spaces[index]
		if unfiltered then
			local bucket<const> = unfiltered._buckets[space]
			if bucket then
				local items<const> = bucket.items
				for i = 1, #items do hydrate_component(view, items[i]) end
			end
		else
			space:visit_active_components(component_class, hydrate_component, view)
		end
	end
	return view
end

function component_work.add_space(space)
	spaces[#spaces + 1] = space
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
				local included<const> = bucket ~= nil and bucket.indices[component] ~= nil
				if view.clock_source == nil or (clocks & view.clock_source) ~= 0 then
					if not included then admit(view, space, component, bucket) end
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
				if bucket ~= nil and bucket.indices[component] ~= nil then view._remove(bucket, component) end
			end
		end
	end
end

return component_work

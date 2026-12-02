local component_class_chain<const> = require('cartlib/component/component_class').chain
local dense_set<const> = require('cartlib/util/dense_set')
local program_batch_set<const> = require('cartlib/util/program_batch_set')

local space<const> = {}
space.__index = space

-- A space materializes only the retained definition and component views that
-- configured systems request. Adding a view hydrates it once; steady updates
-- iterate its dense items directly.

function space.new(id)
	return setmetatable({
		id = id,
		_active_objects = {},
		_active_objects_by_definition = {},
		_active_components_by_class = {},
		_ticking_components_by_clock = {},
		_active_visuals = {},
	}, space)
end

function space:register_definition(definition_id)
	local buckets<const> = self._active_objects_by_definition
	local bucket = buckets[definition_id]
	if bucket ~= nil then
		return bucket.items
	end
	bucket = dense_set.new()
	buckets[definition_id] = bucket
	local objects<const> = self._active_objects
	for object_index = 1, #objects do
		local obj<const> = objects[object_index]
		if obj.definition_id == definition_id then
			dense_set.add(bucket, obj)
		end
	end
	return bucket.items
end

function space:definition_bucket(definition_id)
	return self._active_objects_by_definition[definition_id].items
end

function space:active_visuals()
	return self._active_visuals
end

function space:_admit_visual(comp)
	local visuals<const> = self._active_visuals
	comp._active_visual_index = #visuals + 1
	visuals[comp._active_visual_index] = comp
end

function space:_retire_visual(comp)
	local visuals<const> = self._active_visuals
	local visual_index<const> = comp._active_visual_index
	local last_visual_index<const> = #visuals
	if visual_index < last_visual_index then
		local moved<const> = visuals[last_visual_index]
		visuals[visual_index] = moved
		moved._active_visual_index = visual_index
	end
	visuals[last_visual_index] = nil
	comp._active_visual_index = nil
end

function space:reconcile_component_visual(comp)
	if comp.draw ~= nil then
		if comp._active_visual_index == nil then
			self:_admit_visual(comp)
			return true
		end
	elseif comp._active_visual_index ~= nil then
		self:_retire_visual(comp)
		return true
	end
	return false
end

-- Late views start from the class membership already maintained by each
-- object. A clock lane does not need a second, unfiltered partition view.
function space:_hydrate_component_bucket(bucket, component_class, clocks)
	local add<const> = bucket.add or dense_set.add
	local objects<const> = self._active_objects
	for object_index = 1, #objects do
		local components<const> = objects[object_index]._components_by_class[component_class]
		if components ~= nil then
			for component_index = 1, #components do
				local component<const> = components[component_index]
				if component._active_space == self and (clocks == nil or (component._tick_clocks & clocks) ~= 0) then
					add(bucket, component)
				end
			end
		end
	end
end

function space:register_component_class(component_class)
	local component_buckets<const> = self._active_components_by_class
	local existing<const> = component_buckets[component_class]
	if existing ~= nil then
		return existing.items
	end
	local bucket<const> = dense_set.new()
	component_buckets[component_class] = bucket
	self:_hydrate_component_bucket(bucket, component_class, nil)
	return bucket.items
end

function space:component_bucket(component_class)
	return self._active_components_by_class[component_class].items
end

function space:register_tick_class(component_class, clock_source)
	local tick_buckets = self._ticking_components_by_clock[clock_source]
	if tick_buckets == nil then
		tick_buckets = {}
		self._ticking_components_by_clock[clock_source] = tick_buckets
	end
	local existing<const> = tick_buckets[component_class]
	if existing ~= nil then
		return existing.items
	end
	local bucket
	local program_key<const> = component_class.tick_program
	if program_key ~= nil then
		bucket = program_batch_set.new(program_key)
		bucket.add, bucket.remove = program_batch_set.add, program_batch_set.remove
	else
		bucket = dense_set.new()
		bucket.add, bucket.remove = dense_set.add, dense_set.remove
	end
	tick_buckets[component_class] = bucket
	local class_bucket<const> = self._active_components_by_class[component_class]
	if class_bucket ~= nil then
		local components<const> = class_bucket.items
		for component_index = 1, #components do
			local component<const> = components[component_index]
			if (component._tick_clocks & clock_source) ~= 0 then
				bucket.add(bucket, component)
			end
		end
	else
		self:_hydrate_component_bucket(bucket, component_class, clock_source)
	end
	return bucket.items
end

function space:tick_bucket(component_class, clock_source)
	local bucket<const> = self._ticking_components_by_clock[clock_source][component_class]
	return bucket.items, bucket.program_ends, bucket.programs
end

function space:reconcile_component_tick(comp)
	local classes<const> = component_class_chain(getmetatable(comp))
	local clocks<const> = comp._tick_clocks
	for clock_source, tick_buckets in pairs(self._ticking_components_by_clock) do
		local enabled<const> = (clocks & clock_source) ~= 0
		for class_index = 1, #classes do
			local bucket<const> = tick_buckets[classes[class_index]]
			if bucket ~= nil then
				local included<const> = bucket.indices[comp] ~= nil
				if enabled then
					if not included then
						bucket.add(bucket, comp)
					end
				elseif included then
					bucket.remove(bucket, comp)
				end
			end
		end
	end
end

function space:activate_object(obj)
	local objects<const> = self._active_objects
	local index<const> = #objects + 1
	objects[index] = obj
	obj._active_space = self
	obj._active_object_index = index

	local definition_bucket<const> = self._active_objects_by_definition[obj.definition_id]
	if definition_bucket ~= nil then
		dense_set.add(definition_bucket, obj)
	end
end

function space:deactivate_object(obj)
	local definition_bucket<const> = self._active_objects_by_definition[obj.definition_id]
	if definition_bucket ~= nil then
		dense_set.remove(definition_bucket, obj)
	end

	local objects<const> = self._active_objects
	local index<const> = obj._active_object_index
	local last_index<const> = #objects
	if index < last_index then
		local moved<const> = objects[last_index]
		objects[index] = moved
		moved._active_object_index = index
	end
	objects[last_index] = nil
	obj._active_space = nil
	obj._active_object_index = nil
end

function space:activate_component(comp, visual_sequence)
	comp._active_space = self
	local classes<const> = component_class_chain(getmetatable(comp))
	local component_buckets<const> = self._active_components_by_class
	for class_index = 1, #classes do
		local bucket<const> = component_buckets[classes[class_index]]
		if bucket ~= nil then
			dense_set.add(bucket, comp)
		end
	end
	local clocks<const> = comp._tick_clocks
	if clocks ~= 0 then
		for clock_source, tick_buckets in pairs(self._ticking_components_by_clock) do
			if (clocks & clock_source) ~= 0 then
				for class_index = 1, #classes do
					local bucket<const> = tick_buckets[classes[class_index]]
					if bucket ~= nil then
						bucket.add(bucket, comp)
					end
				end
			end
		end
	end
	if comp.is_visual then
		comp._visual_sequence = visual_sequence
		if comp.draw ~= nil then
			self:_admit_visual(comp)
		end
	end
end

function space:deactivate_component(comp)
	if comp.is_visual then
		if comp._active_visual_index ~= nil then
			self:_retire_visual(comp)
		end
		comp._visual_sequence = nil
	end

	local classes<const> = component_class_chain(getmetatable(comp))
	for _, tick_buckets in pairs(self._ticking_components_by_clock) do
		for class_index = 1, #classes do
			local bucket<const> = tick_buckets[classes[class_index]]
			if bucket ~= nil and bucket.indices[comp] ~= nil then
				bucket.remove(bucket, comp)
			end
		end
	end
	local component_buckets<const> = self._active_components_by_class
	for class_index = 1, #classes do
		local bucket<const> = component_buckets[classes[class_index]]
		if bucket ~= nil then
			dense_set.remove(bucket, comp)
		end
	end
	comp._active_space = nil
end

return space

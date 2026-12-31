local is_instance<const> = require('cartlib/component/component_class').is_instance
local dense_set<const> = require('cartlib/util/dense_set')

local space<const> = {}
space.__index = space

function space.new(id)
	return setmetatable({
		id = id,
		_active_objects = {},
		_active_objects_by_definition = {},
		_active_visuals = {},
		_visuals_ordered = true,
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

-- The visuals of a space stand in the order they are drawn in: by order plus
-- presentation order, and among equals by admission. A change only marks the
-- list. The next draw puts it right in one pass: a visual that still stands
-- right costs one comparison with the one before it, and one that does not
-- walks back to its place.
function space:ordered_visuals()
	local visuals<const> = self._active_visuals
	if self._visuals_ordered then
		return visuals
	end
	local count<const> = #visuals
	local kept = 0
	local last_key = 0
	local last_sequence = 0
	for index = 1, count do
		local visual<const> = visuals[index]
		-- A retired visual left false in its place.
		if visual then
			local key<const> = visual.order + visual.presentation_order
			local sequence<const> = visual._visual_sequence
			local slot = kept + 1
			if kept == 0 or key > last_key or (key == last_key and sequence > last_sequence) then
				last_key = key
				last_sequence = sequence
			else
				local after = visuals[kept]
				while true do
					visuals[slot] = after
					after._active_visual_index = slot
					slot = slot - 1
					if slot == 1 then break end
					after = visuals[slot - 1]
					local after_key<const> = after.order + after.presentation_order
					if after_key < key or (after_key == key and after._visual_sequence < sequence) then break end
				end
			end
			kept = kept + 1
			if slot ~= index then
				visuals[slot] = visual
				visual._active_visual_index = slot
			end
		end
	end
	for index = kept + 1, count do
		visuals[index] = nil
	end
	self._visuals_ordered = true
	return visuals
end

function space:_admit_visual(comp)
	local visuals<const> = self._active_visuals
	local index<const> = #visuals + 1
	visuals[index] = comp
	comp._active_visual_index = index
	self._visuals_ordered = false
end

function space:_retire_visual(comp)
	self._active_visuals[comp._active_visual_index] = false
	comp._active_visual_index = nil
	self._visuals_ordered = false
end

function space:reconcile_component_visual(comp)
	if comp.draw ~= nil then
		if comp._active_visual_index == nil then
			self:_admit_visual(comp)
		end
	elseif comp._active_visual_index ~= nil then
		self:_retire_visual(comp)
	end
end

function space:visit_active_components(component_class, visit, context)
	local objects<const> = self._active_objects
	for object_index = 1, #objects do
		local components<const> = objects[object_index]._components
		for component_index = 1, #components do
			local component<const> = components[component_index]
			if component._admitted and is_instance(component, component_class) then
				visit(context, component)
			end
		end
	end
end

function space:activate_object(obj)
	local objects<const> = self._active_objects
	local index<const> = #objects + 1
	objects[index] = obj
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
	obj._active_object_index = nil
end

function space:activate_component(comp, visual_sequence)
	comp._admitted = true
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

	comp._admitted = nil
end

return space

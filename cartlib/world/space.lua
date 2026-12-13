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

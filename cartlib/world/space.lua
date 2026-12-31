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
		_retired_visual_count = 0,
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
-- list, and the next draw puts it right.
local drawn_before<const> = function(a, b)
	local a_key<const> = a.order + a.presentation_order
	local b_key<const> = b.order + b.presentation_order
	return a_key < b_key or (a_key == b_key and a._visual_sequence < b._visual_sequence)
end

-- Visuals taken out of the list while it is put right; empty in between.
local misplaced<const> = {}

function space:visual_order_changed()
	self._visuals_ordered = false
end

-- One pass closes the places of retired visuals and compares each visual with
-- the last one kept. Two neighbours that changed places swap. Of any other
-- wrong pair either can be the one that moved, so both come out; only these are
-- sorted, and go back in from the end of the list.
function space:ordered_visuals()
	local visuals<const> = self._active_visuals
	if self._visuals_ordered then
		return visuals
	end
	local count<const> = #visuals
	local kept = 0
	local misplaced_count = 0
	local last, last_key
	for index = 1, count do
		local visual<const> = visuals[index]
		if visual then
			local key<const> = visual.order + visual.presentation_order
			if kept == 0 or key > last_key or (key == last_key and visual._visual_sequence > last._visual_sequence) then
				kept = kept + 1
				if kept ~= index then
					visuals[kept] = visual
					visual._active_visual_index = kept
				end
				last = visual
				last_key = key
			elseif kept == 1 or drawn_before(visuals[kept - 1], visual) then
				visuals[kept] = visual
				visual._active_visual_index = kept
				kept = kept + 1
				visuals[kept] = last
				last._active_visual_index = kept
			else
				misplaced[misplaced_count + 1] = last
				misplaced_count = misplaced_count + 2
				misplaced[misplaced_count] = visual
				kept = kept - 1
				last = visuals[kept]
				last_key = last.order + last.presentation_order
			end
		end
	end
	local slot = kept + misplaced_count
	for index = slot + 1, count do
		visuals[index] = nil
	end
	if misplaced_count ~= 0 then
		table.sort(misplaced, drawn_before)
		for index = misplaced_count, 1, -1 do
			local visual<const> = misplaced[index]
			misplaced[index] = nil
			local key<const> = visual.order + visual.presentation_order
			while kept ~= 0 do
				local before<const> = visuals[kept]
				local before_key<const> = before.order + before.presentation_order
				if before_key < key or (before_key == key and before._visual_sequence < visual._visual_sequence) then break end
				visuals[slot] = before
				before._active_visual_index = slot
				slot = slot - 1
				kept = kept - 1
			end
			visuals[slot] = visual
			visual._active_visual_index = slot
			slot = slot - 1
		end
	end
	self._retired_visual_count = 0
	self._visuals_ordered = true
	return visuals
end

-- Retired visuals leave their places open until the next draw. A space that is
-- not drawn closes them here, once they are more than half of the list.
function space:_admit_visual(comp)
	local visuals<const> = self._active_visuals
	if self._retired_visual_count > #visuals >> 1 then
		self:ordered_visuals()
	end
	local index<const> = #visuals + 1
	visuals[index] = comp
	comp._active_visual_index = index
	self._visuals_ordered = false
end

-- False in its place keeps the others in their order.
function space:_retire_visual(comp)
	self._active_visuals[comp._active_visual_index] = false
	comp._active_visual_index = nil
	self._retired_visual_count = self._retired_visual_count + 1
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

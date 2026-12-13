-- Dense slots belong to a compiled tree, not the authored selector. The
-- same key can appear at different offsets in simultaneously live programs.
local blackboard<const> = {}
local blackboard_instance<const> = {}
blackboard_instance.__index = blackboard_instance

local set_slot<const> = function(self, slot, value)
	self._values[slot] = value
end

local set_observed_slot<const> = function(self, slot, value)
	local values<const> = self._values
	if values[slot] ~= value then
		values[slot] = value
		local notify<const> = self._notifications[slot]
		if notify ~= nil then
			notify(self._execution, values)
		end
	end
end

function blackboard.compile(entries)
	local keys<const> = {}
	local slots_by_selector<const> = {}
	local initial_values<const> = {}
	for index = 1, #entries do
		local entry<const> = entries[index]
		local key<const> = entry.name
		keys[index] = key
		slots_by_selector[entry] = index
		initial_values[index] = entry.initial_value
	end
	return {
		keys = keys,
		slots_by_selector = slots_by_selector,
		initial_values = initial_values,
	}
end

function blackboard.key(name, initial_value)
	return {
		name = name,
		initial_value = initial_value,
	}
end

function blackboard.new(layout, execution)
	local self<const> = setmetatable({
		_layout = layout,
		_values = table.copy(layout.initial_values),
		_set_slot = set_slot,
	}, blackboard_instance)
	if layout.notifications then
		self._notifications = layout.notifications
		self._execution = execution
		self._set_slot = set_observed_slot
	end
	return self
end

function blackboard_instance:reset()
	local layout<const> = self._layout
	local initial_values<const> = layout.initial_values
	for slot = 1, #layout.keys do
		self:_set_slot(slot, initial_values[slot])
	end
end

function blackboard_instance:get(selector)
	return self._values[self._layout.slots_by_selector[selector]]
end

function blackboard_instance:set(selector, value)
	self:_set_slot(self._layout.slots_by_selector[selector], value)
end

return blackboard

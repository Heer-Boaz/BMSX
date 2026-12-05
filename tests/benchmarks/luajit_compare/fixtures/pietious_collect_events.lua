-- Pietious breakablewall: cartlib/fsm/fsm.lua:200-220, retaining Lua pairs
-- and recursion. No dependency on table iteration order. Inputs below have
-- the shape emitted by compile_handlers and state_definition.new.
local default_event_filter, unfiltered_event_filter = {}, {}
local function collect_event_list(def, list, seen)
	for name, handler in pairs(def.on) do
		local emitter = handler.emitter
		local unfiltered = handler.unfiltered
		local filters = seen[name]
		if not filters then
			filters = {}
			seen[name] = filters
		end
		local key = unfiltered and unfiltered_event_filter or emitter or default_event_filter
		if not filters[key] then
			list[#list + 1] = { name = name, emitter = emitter, unfiltered = unfiltered }
			filters[key] = true
		end
	end
	local states = def.states
	local state_ids = def.state_ids
	for i = 1, def.state_count do
		collect_event_list(states[state_ids[i]], list, seen)
	end
end

local function apply_weapon_contact() end
local def = {
	on = { ['overlap.begin'] = { source = apply_weapon_contact }, ['overlap.stay'] = { source = apply_weapon_contact } },
	states = { active = { on = {}, state_count = 0, states = {}, state_ids = {} } }, state_ids = { 'active' }, state_count = 1,
}
return function()
	local checksum = 0
	for i = 1, 128 do
		local list, seen = {}, {}
		collect_event_list(def, list, seen)
		if #list ~= 2 or list[1].name == list[2].name
			or not seen['overlap.begin'][default_event_filter] or not seen['overlap.stay'][default_event_filter] then return -1 end
		checksum = checksum + #list
	end
	return checksum
end

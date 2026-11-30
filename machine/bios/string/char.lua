local requests<const> = require('kernel/heap_control_ids')
local raise_error<const> = require('kernel/raise')
local tags<const> = require('kernel/value_type')
local layout<const> = require('kernel/gc_runtime_layout')

bss string_result: pair

return function(...)
	-- The raw string id must reach its public value without another
	-- allocation in this window.
	blua32.reserve_window()
	-- The exception handler reads the incoming tuple from the stopped call.
	local id<const>, fault<const> = blua32.svc_values(requests.intern_string_arguments, cop0.event_cycles)
	if fault ~= 0 or id == 0 then
		raise_error(fault ~= 0 and 'Invalid argument.' or 'Out of memory.')
	end

	local payload<const>: *u32 = string_result
	local tag<const>: *u32 = string_result + layout.value_cell_tag_offset
	local result<const>: *value = string_result
	*payload, *tag = id, tags.string_tag
	return *result
end

local requests<const> = require('kernel/heap_control_ids')
local raise_error<const> = require('kernel/raise')
return function(...)
	-- The raw string id must reach its public value without another
	-- allocation in this window.
	blua32.reserve_window()
	-- The exception handler reads the incoming tuple from the stopped call.
	local id<const>, fault<const> = blua32.svc_values(requests.intern_string_arguments, cop0.event_cycles)
	if fault ~= 0 or id == 0 then
		raise_error(fault ~= 0 and 'Invalid argument.' or 'Out of memory.')
	end

	return blua32.string_from_id(id)
end

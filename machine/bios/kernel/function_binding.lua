module<const, unsafe>

local cartridge_rom<const> = require('kernel/string_record').rom_read_address
local tags<const> = require('kernel/value_type')
local fault<const> = require('kernel/fault_control')
local _image_layout<const> = require('kernel/system_image_bind')

-- Only dynamic Value dispatch needs a tag. Typed Fn calls have a one-word
-- handle; their compiler-owned low-bit test selects the same physical entries.
local entry_pc<const> = function(payload: word, kind: word): addr effects(read_heap, trap, unsafe)
	if kind == word(tags.closure_tag) then
		local closure<const>: *closure_record = addr(payload)
		return closure.code
	elseif kind ~= word(tags.code_tag) then
		blua32.fault(fault.raised, fault.call_non_function, cop0.event_cycles)
	end
	local record<const>: *launch_function_record = cartridge_rom(payload)
	return record.code
end

return { entry_pc = entry_pc }

module<const>

local requests<const> = require('kernel/heap_control_ids')
local fault_control<const> = require('kernel/fault_control')
local tags<const> = require('kernel/value_type')
local layout<const> = require('kernel/gc_runtime_layout')

bss string_result: pair

local concat<const> = function(count)
	-- The raw string id must reach its public value without another
	-- allocation in this window.
	blua32.reserve_window()
	-- The caller lends consecutive payload/tag words below this window.
	local first<const> = blua32.register_basis() - 2 * count
	local id<const>, fault<const> = blua32.svc_resumable(requests.intern_string_arguments,
		first, count, cop0.event_cycles)

	if fault ~= 0 or id == 0 then blua32.fault(fault_control.raised, fault ~= 0 and fault_control.invalid_argument or fault_control.out_of_memory) end
	local payload<const>: *u32 = string_result
	local tag<const>: *u32 = string_result + layout.value_cell_tag_offset
	*payload, *tag = id, tags.string_tag
	return string_result
end

return { concat = concat }

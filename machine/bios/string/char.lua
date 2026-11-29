local strings<const> = require('kernel/allocate_string_slice')
local slices<const> = require('kernel/string_slice')
local layout<const> = require('kernel/gc_runtime_layout')
local tags<const> = require('kernel/value_type')
local raise_error<const> = require('kernel/raise')

local control_count_mask<const> = (1 << 18) - 1
local window_mask<const> = (1 << 20) - 1
local ram_word_mask<const> = 0x003ffffc

bss character_result: value

return function(...)

	-- The caller places its contiguous arguments immediately below the incoming
	-- software basis. The enclosing hardware activation may serve many calls.
	local count<const> = select('#', ...)
	local current_thread<const>: *addr = layout.current_thread_address
	local owner<const> = *current_thread
	local context<const>: *stopped_thread = owner
	local depth<const> = context.frame_depth & control_count_mask
	local frame<const>: *stopped_frame = layout.ram_base
		+ ((context.frame_block + (depth - 1) * sizeof(stopped_frame)) & ram_word_mask)
	local first<const> = (frame.stack_base & window_mask) + (frame.register_base & window_mask) - count
	local id<const>, fault<const> = strings.intern_value_window(layout.management_offset, owner,
		first, count, slices.chars_source, cop0.event_cycles)
	if fault ~= 0 or id == 0 then
		raise_error(fault ~= 0 and 'Invalid argument.' or 'Out of memory.')
	end

	local payload<const>: *u32 = character_result
	local tag<const>: *u8 = character_result + layout.value_cell_tag_offset
	*payload, *tag = id, tags.string_tag
	local slot<const>: *value = character_result
	local result<const> = *slot
	return result
end

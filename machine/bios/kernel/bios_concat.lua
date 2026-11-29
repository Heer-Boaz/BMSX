module<const>

local layout<const> = require('kernel/gc_runtime_layout')
local tags<const> = require('kernel/value_type')
local strings<const> = require('kernel/allocate_string_slice')
local slices<const> = require('kernel/string_slice')
local fault_control<const> = require('kernel/fault_control')

local control_count_mask<const> = (1 << 18) - 1
local window_mask<const> = (1 << 20) - 1
local word_mask<const> = 0x003ffffc
local invalid_argument<const> = 10
local out_of_memory<const> = 9

bss result_cell: value

local concat<const> = function(count)
	local current_thread<const>: *addr = layout.current_thread_address

	-- The caller's original Values are immediately below the borrowed basis.
	-- They stay in the physical stack and remain roots throughout recovery.
	local owner<const> = *current_thread
	local context<const>: *stopped_thread = owner
	local depth<const> = context.frame_depth & control_count_mask
	local frame<const>: *stopped_frame = layout.ram_base
		+ ((context.frame_block + (depth - 1) * sizeof(stopped_frame)) & word_mask)
	local first<const> = (frame.stack_base & window_mask) + (frame.register_base & window_mask) - count
	local id<const>, fault<const> = strings.intern_value_window(layout.management_offset, owner, first, count,
		slices.concat_source, cop0.event_cycles)

	local result
	if id ~= 0 then
		local payload<const>: *u32 = result_cell
		local tag<const>: *u8 = result_cell + layout.value_cell_tag_offset
		*payload, *tag = id, tags.string_tag
		local value<const>: *value = result_cell
		result = *value
	end
	if fault ~= 0 or id == 0 then blua32.fault(fault_control.raised, fault ~= 0 and invalid_argument or out_of_memory) end
	return result
end

return { concat = concat }

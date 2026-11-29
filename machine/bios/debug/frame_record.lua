module<const>

local layout<const> = require('kernel/gc_runtime_layout')
local fault<const> = require('kernel/fault_control')

local abi<const> = require('bmsx/blua32')
local captures<const> = require('kernel/gc_capture_trace').internal
bss inspected_value: value

local tags<const> = require('kernel/value_type')

local register_planes<const> = function(thread, basis, ordinal)
	local context<const>: *new_thread_record = blua32.payload(thread)
	local slot<const> = basis + ordinal
	if ordinal < 0 or slot >= context.stack_capacity then
		blua32.svc_value(fault.raised, fault.invalid_argument)
		return
	end
	return context.stack_block + 4 * slot, context.stack_block + 4 * context.stack_capacity + slot
end

local set_register<const> = function(thread, index, ordinal, value)
	local w<const>, t<const> = register_planes(thread, index, ordinal)
	local word<const>: *u32 = w
	local kind<const>: *u8 = t
	*word, *kind = blua32.payload(value), blua32.tag(value)
end

local materialize<const> = function(tag, payload)
	local word<const>: *u32 = inspected_value
	local kind<const>: *u8 = inspected_value + layout.value_cell_tag_offset
	*word, *kind = payload, tag
	local result<const>: *value = inspected_value
	return *result
end

local get_register<const> = function(thread, index, ordinal)
	local w<const>, t<const> = register_planes(thread, index, ordinal)
	local word<const>: *u32 = w
	local kind<const>: *u8 = t
	return materialize(*kind, *word)
end

local capture_owner<const> = function(thread, index, ordinal)
	local closure<const> = get_register(thread, index, abi.call_closure)
	if blua32.tag(closure) ~= tags.closure_tag or ordinal < 0 or ordinal >= captures.capture_count(blua32.payload(closure)) then
		blua32.svc_value(fault.raised, fault.invalid_argument)
	end
	return closure
end

return {
	set_register = set_register, get_register = get_register, capture_owner = capture_owner,
	internal = { register_planes = register_planes, materialize = materialize },
}

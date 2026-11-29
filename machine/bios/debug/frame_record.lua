module<const>

local layout<const> = require('kernel/gc_runtime_layout')
local fault<const> = require('kernel/fault_control')

local abi<const> = require('bmsx/blua32')
local captures<const> = require('kernel/gc_capture_trace').internal
bss inspected_value: value

local tags<const> = require('kernel/value_type')

local address<const> = function(thread, index)
	if blua32.tag(thread) ~= tags.thread_tag then
		blua32.svc_value(fault.raised, fault.invalid_argument)
		return
	end
	index = index & -1
	local context<const>: *new_thread_record = blua32.payload(thread)
	if index < 0 or index >= (context.frame_depth & 0x3ffff) then
		blua32.svc_value(fault.raised, fault.invalid_argument)
		return
	end
	return layout.ram_base + ((context.frame_block + index * sizeof(stopped_frame)) & 0x003ffffc)
end

local header<const> = function(thread, index)
	local frame<const>: *stopped_frame = address(thread, index)
	local flags<const> = frame.flags
	local domain<const> = (flags & 8) == 0 and -1 or ((flags >> 4) & 1)
	return frame.fn, frame.pc, frame.call_site, domain, (flags & 2) ~= 0
end

local register_planes<const> = function(thread, index, ordinal)
	local frame<const>: *stopped_frame = address(thread, index)
	local base<const> = frame.register_base & 0xfffff
	local reg<const> = ordinal & -1
	if reg < 0 or reg >= (frame.stack_capacity & 0xfffff) - base then
		blua32.svc_value(fault.raised, fault.invalid_argument)
		return
	end
	local context<const>: *new_thread_record = blua32.payload(thread)
	local slot<const> = (frame.stack_base & 0xfffff) + base + reg
	local word<const>: *u32 = layout.ram_base + ((context.stack_block + 4 * slot) & 0x003ffffc)
	local kind<const>: *u8 = layout.ram_base + ((context.stack_block + 4 * context.stack_capacity + slot) & 0x003fffff)
	return word, kind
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
	header = header, set_register = set_register, get_register = get_register, capture_owner = capture_owner,
	internal = { address = address, register_planes = register_planes, materialize = materialize },
}

module<const>

local tables<const> = require('kernel/table_grow').internal
local types<const> = require('kernel/value_type')
local strings<const> = require('kernel/string_record')
local fault<const> = require('kernel/fault_control')
local layout<const> = require('kernel/gc_runtime_layout')
local max_key<const> = 0x7fffffff
local read_own<const> = require('kernel/table_read').read_own

local present<const> = function(record, key)
	local _<const>, found<const> = tables.probe_own(record, types.integer_tag, key)
	return found
end

local measure<const> = function(target)
	local kind<const>, record<const> = blua32.tag(target), blua32.payload(target)
	if kind == types.string_tag then return strings.byte_length(record), false end
	if kind ~= types.table_tag then
		blua32.fault(fault.raised, 0)
		return nil, false
	end
	local header<const>: *table_creation_header = record
	if header.metatable ~= 0 then
		local head<const>: *root_head_input = layout.ram_base + layout.management_offset + layout.remark_head_offset
		local method<const> = read_own(header.metatable, types.string_tag, head.length)
		if method ~= nil then return method, true end
	end
	local low = header.length
	-- At the end of an array-only table there is no successor to probe.
	if low == header.array_capacity and header.hash_capacity == 0 then
		if low == 0 then return 0, false end
		local tags<const>: *u8 = header.array_storage + 4 * low
		if low > 0 and tags[low - 1] ~= types.nil_tag then return low, false end
	end
	local high
	if low ~= 0 and not present(record, low) then
		high, low = low, 0
	else
		if low == max_key or not present(record, low + 1) then return low, false end
		low = low + 1
		while true do
			high = low > 0x3fffffff and max_key or low * 2
			if low == max_key or not present(record, high) then break end
			low = high
		end
	end
	while high - low > 1 do
		local middle<const> = low + ((high - low) >> 1)
		if present(record, middle) then low = middle else high = middle end
	end
	header.length = low
	return low, false
end

return { measure = measure, internal = { present = present } }

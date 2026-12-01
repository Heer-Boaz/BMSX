module<const>

local tables<const> = require('kernel/table_grow').internal
local types<const> = require('kernel/value_type')
local _managed<const> = require('kernel/managed_record_layout')
local strings<const> = require('kernel/string_record')
local fault<const> = require('kernel/fault_control')
local layout<const> = require('kernel/gc_runtime_layout')
local max_key<const> = 0x7fffffff
local lookup<const> = require('kernel/table_read')

local present<const> = function(record, key)
	local _<const>, found<const> = tables.probe_own(record, types.integer_tag, key)
	return found
end

-- A nil tag selects the primitive length word. Otherwise the words
-- are the actual metamethod payload and tag.
local measure<const> = function(record, kind)
	if kind == types.string_tag then return strings.byte_length(record), 0 end
	if kind == types.array_tag then
		local array<const>: *managed_record_header = record
		return array.length, 0
	end
	if kind ~= types.table_tag then
		blua32.fault(fault.raised, 0)
		return 0, 0
	end
	local header<const>: *table_creation_header = record
	if header.metatable ~= 0 then
		local head<const>: *root_head_input = layout.ram_base + layout.management_offset + layout.remark_head_offset
		local method<const> = lookup.read_own(header.metatable, types.string_tag, head.length)
		if method ~= nil then
			return blua32.payload(method), blua32.tag(method)
		end
	end
	local low = header.length
	-- At the end of an array-only table there is no successor to probe.
	if low == header.array_capacity and header.hash_capacity == 0 then
		if low == 0 then return 0, 0 end
		local tags<const>: *u8 = header.array_storage + 4 * low
		if low > 0 and tags[low - 1] ~= types.nil_tag then return low, 0 end
	end
	local high
	if low ~= 0 and not present(record, low) then
		high, low = low, 0
	else
		if low == max_key or not present(record, low + 1) then return low, 0 end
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
	return low, 0
end

return { measure = measure, internal = { present = present } }

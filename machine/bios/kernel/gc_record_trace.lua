module<const>

local format<const> = require('kernel/managed_record_layout')
local layout<const> = require('kernel/gc_runtime_layout')
local mark<const> = require('kernel/gc_mark')

struct managed_record_frontier
	record: addr
	cursor: u32
end

-- Each admitted record costs one object visit. The immutable descriptor lists
-- only references, already flattened through inline structs. A Value is one
-- indivisible two-word edge; an individual quantum can exceed its limit by
-- that final edge's one extra word, never by an unbounded payload scan.
local trace<const> = function(control, arena, metadata, address, cursor, work, limit, pending_string_work, replace_color_byte)
	local object<const>: *managed_record_header = address
	local descriptor<const>: *managed_type_descriptor = object.type_id
	local edges<const>: *managed_record_edge = descriptor.edges
	local count<const> = descriptor.edge_count
	while cursor < count and work < limit do
		local edge<const>: *managed_record_edge = &edges[cursor]
		local value<const>: *u32 = address + format.header_bytes + edge.offset
		local tag = edge.kind
		work = work + 1
		if tag == format.value_edge then tag = value[1] work = work + 1 end
		local payload<const> = value[0]
		if payload ~= 0 then
			local _<const>, added<const> = mark.mark_value(control, arena, metadata, tag, payload, 4, replace_color_byte)
			pending_string_work = pending_string_work + added
		end
		cursor = cursor + 1
		work = work + pending_string_work
		pending_string_work = 0
	end
	local frontier<const>: *managed_record_frontier = layout.ram_base + control + 0x34
	if cursor < count then
		frontier.record = address
		frontier.cursor = cursor
	else
		frontier.record = 0
		frontier.cursor = 0
	end
	return work, pending_string_work
end

return { trace = trace }

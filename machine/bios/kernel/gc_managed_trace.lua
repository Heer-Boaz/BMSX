module<const>

local format<const> = require('kernel/managed_record_layout')
local layout<const> = require('kernel/gc_runtime_layout')
local mark<const> = require('kernel/gc_mark')
local addresses<const> = require('kernel/metadata_address')

struct managed_object_frontier
	record: addr
	cursor: u32
end

-- Each admitted object costs one visit. Only descriptor edges are visited;
-- a scalar array costs no per-element work. One flattened cursor spans all
-- array elements and survives suspension in the existing collector frontier.
-- A Value is one indivisible two-word edge; the final edge may exceed a
-- quantum by one word, never by an unbounded payload scan.
local trace<const> = function(control, arena, metadata, address, cursor, work, limit, pending_string_work, replace_color_byte)
	local object<const>: *managed_record_header = address
	local descriptor<const>: *managed_type_descriptor = object.type_id
	local edges<const>: *managed_record_edge = addresses.bind(object.type_id, descriptor.edges)
	local per_element<const> = descriptor.edge_count
	local array<const> = descriptor.kind == format.array_descriptor
	local count<const> = array and per_element * object.length or per_element
	local element, edge_index, element_payload = 0, cursor, address + format.header_bytes
	if array and per_element ~= 0 then
		element = cursor // per_element
		edge_index = cursor - element * per_element
		element_payload = element_payload + element * descriptor.stride
	end
	while cursor < count and work < limit do
		local edge<const>: *managed_record_edge = &edges[edge_index]
		local value<const>: *u32 = element_payload + edge.offset
		local tag = edge.kind
		work = work + 1
		if tag == format.value_edge then tag = value[1] work = work + 1 end
		local payload = value[0]
		if tag == format.callable_edge then
			if (payload & 1) ~= 0 then payload = 0 else tag = format.closure_kind end
		end
		if payload ~= 0 then
			local _<const>, added<const> = mark.mark_value(control, arena, metadata, tag, payload, 4, replace_color_byte)
			pending_string_work = pending_string_work + added
		end
		cursor = cursor + 1
		edge_index = edge_index + 1
		if array and edge_index == per_element then
			edge_index = 0
			element_payload = element_payload + descriptor.stride
		end
		work = work + pending_string_work
		pending_string_work = 0
	end
	local frontier<const>: *managed_object_frontier = layout.ram_base + control + 0x34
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

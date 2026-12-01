module<const>

-- Managed headers carry live owner-bound TypeIds. Immutable descriptor words
-- contain raw mapped references, resolved from that owner when traversed.
struct managed_record_header
	header: u32
	gray: u32
	type_id: addr
	length: u32 -- zero for records/cells, array length or typed closure capture count
end

struct managed_type_descriptor
	kind: u32
	body_bytes: u32
	alignment: u32
	stride: u32
	edge_count: u32
	edges: addr
	name: addr
	field_count: u32
	fields: addr
	element: addr
	flags: u32
	reserved: u32
end

struct managed_record_edge
	offset: u32
	kind: u8
	reserved: u8[3]
end

struct managed_field_descriptor
	name: addr
	type_ref: addr
	offset: u32
	flags: u32
end

struct managed_type_reference
	kind: u32
	detail: addr
end

struct managed_signature_descriptor
	parameter_count: u32
	result_count: u32
	effects: u32
	flags: u32
	parameters: addr
	results: addr
	contract: addr
	contract_bytes: u32
end

return { record_kind = 13, closure_kind = 7, array_kind = 14, record_descriptor = 1,
	array_descriptor = 2, closure_descriptor = 3, cell_descriptor = 4, inline_descriptor = 5,
	fixed_array_descriptor = 7, header_bytes = 16, callable_edge = 16, value_edge = 255 }

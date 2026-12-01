module<const>

-- The single admitted managed-object layout; metadata addresses are immutable
-- bus-qualified ROM addresses, including their physical cartridge socket.
struct managed_record_header
	header: u32
	gray: u32
	type_id: addr
	length: u32 -- zero for records, immutable element count for arrays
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

return { record_kind = 13, array_kind = 14, record_descriptor = 1, array_descriptor = 2, inline_descriptor = 5, header_bytes = 16, value_edge = 255 }

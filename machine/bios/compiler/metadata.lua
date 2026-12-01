module<const, unsafe>

local format<const> = require('kernel/managed_record_layout')
local strings<const> = require('kernel/string_record')

-- Resident metadata belongs to the same arena allocation as its functions.
-- Offsets are planned before allocation; addresses are written once while the
-- arena block is private. Every resulting closure retains the allocation owner.
local metadata<const> = {}
local nullable_bit<const> = 0x80000000

local align<const> = function(value, alignment)
	return (value + alignment - 1) & -alignment
end

local edge_kind<const> = function(reference)
	local kind<const> = reference.kind
	if kind == 7 then return 5 end
	if kind == 8 then return 6 end
	if kind == 9 then return 9 end
	if kind == 10 then return format.callable_edge end
	if kind == 11 then return format.record_kind end
	if kind == 12 then return format.array_kind end
	if kind == 15 then return format.value_edge end
	return 0
end

local width<const> = function(reference)
	if reference.kind == 0 then return 0 end
	if reference.kind == 15 then return 8 end
	return 4
end

local allocate<const> = function(plan, bytes, alignment)
	local offset<const> = align(plan.bytes, alignment)
	plan.bytes = offset + bytes
	return offset
end

local name_record<const> = function(plan, name)
	local previous<const> = plan.name_offsets[name]
	if previous ~= nil then return previous end
	local offset<const> = allocate(plan, align(16 + #name, 8), 8)
	plan.name_offsets[name] = offset
	plan.names[#plan.names + 1] = name
	return offset
end

local add_signature<const> = function(plan, signature)
	local previous<const> = plan.signature_by_source[signature]
	if previous ~= nil then return previous end
	local item<const> = {
		source = signature,
		name = plan.prefix .. '.signature.' .. tostring(#plan.signatures + 1),
		offset = allocate(plan, 32, 8),
	}
	plan.signature_by_source[signature] = item
	plan.signatures[#plan.signatures + 1] = item
	return item
end

local add_descriptor<const> = function(plan, descriptor)
	local previous<const> = plan.descriptor_by_source[descriptor]
	if previous ~= nil then return previous end
	local item<const> = { source = descriptor, offset = allocate(plan, 48, 8) }
	plan.descriptor_by_source[descriptor] = item
	plan.descriptors[#plan.descriptors + 1] = item
	return item
end

local visit_reference<const> = function(plan, reference)
	if reference.kind == 10 then add_signature(plan, reference.signature)
	elseif reference.resident_descriptor ~= nil then add_descriptor(plan, reference.resident_descriptor) end
end

local reference_name<const> = function(plan, reference)
	if reference.kind == 10 then return plan.signature_by_source[reference.signature].name end
	if reference.kind == 11 or reference.kind == 12 or reference.kind == 13 then return reference.name end
	return ''
end

local contract_reference_bytes<const> = function(plan, reference)
	return 8 + align(#reference_name(plan, reference), 4)
end

function metadata.plan(program)
	local plan<const> = {
		prefix = program.chunk_name,
		bytes = 0,
		signatures = {}, signature_by_source = {},
		descriptors = {}, descriptor_by_source = {},
		names = {}, name_offsets = {},
	}
	local protos<const> = program.protos
	for index = 1, #protos do
		local proto<const> = protos[index]
		proto.metadata_signature = add_signature(plan, proto.signature)
		proto.metadata_environment = add_descriptor(plan, proto.environment)
	end
	-- Both queues grow as nested callable and cell references are discovered.
	-- A source node is planned once even when many signatures share it.
	local signature_cursor, descriptor_cursor = 1, 1
	while signature_cursor <= #plan.signatures or descriptor_cursor <= #plan.descriptors do
		while signature_cursor <= #plan.signatures do
			local signature<const> = plan.signatures[signature_cursor].source
			for index = 1, #signature.parameters do visit_reference(plan, signature.parameters[index]) end
			for index = 1, #signature.results do visit_reference(plan, signature.results[index]) end
			signature_cursor = signature_cursor + 1
		end
		while descriptor_cursor <= #plan.descriptors do
			local descriptor<const> = plan.descriptors[descriptor_cursor].source
			for index = 1, #descriptor.fields do visit_reference(plan, descriptor.fields[index].type) end
			descriptor_cursor = descriptor_cursor + 1
		end
	end
	for index = 1, #plan.descriptors do
		local item<const> = plan.descriptors[index]
		local descriptor<const> = item.source
		item.name = name_record(plan, descriptor.name)
		item.fields = #descriptor.fields == 0 and 0 or allocate(plan, #descriptor.fields * 16, 4)
		item.refs = #descriptor.fields == 0 and 0 or allocate(plan, #descriptor.fields * 8, 4)
		item.edges = #descriptor.edges == 0 and 0 or allocate(plan, #descriptor.edges * 8, 4)
		for field_index = 1, #descriptor.fields do name_record(plan, descriptor.fields[field_index].name) end
	end
	for index = 1, #plan.signatures do
		local item<const> = plan.signatures[index]
		local signature<const> = item.source
		item.parameters = #signature.parameters == 0 and 0 or allocate(plan, #signature.parameters * 8, 4)
		item.results = #signature.results == 0 and 0 or allocate(plan, #signature.results * 8, 4)
		local bytes = 16
		for parameter = 1, #signature.parameters do bytes = bytes + contract_reference_bytes(plan, signature.parameters[parameter]) end
		for result = 1, #signature.results do bytes = bytes + contract_reference_bytes(plan, signature.results[result]) end
		item.contract_bytes = bytes
	end
	-- Signature contracts use the same canonical, address-free bytes as ROM
	-- images. The manifest is sorted by complete name, never by a hash.
	local ordered<const> = {}
	for index = 1, #plan.signatures do
		local item<const> = plan.signatures[index]
		local insertion = #ordered + 1
		while insertion > 1 and ordered[insertion - 1].name > item.name do
			ordered[insertion] = ordered[insertion - 1]
			insertion = insertion - 1
		end
		ordered[insertion] = item
	end
	plan.manifest_order = ordered
	plan.manifest = allocate(plan, 4, 4)
	for index = 1, #ordered do
		local item<const> = ordered[index]
		item.manifest_entry = allocate(plan, 16 + align(#item.name, 4), 4)
		item.contract = allocate(plan, item.contract_bytes, 4)
	end
	plan.bytes = align(plan.bytes, 8)
	return plan
end

local write_bytes<const> = function(address, text)
	local target<const>: *u8 = address
	local source<const> = blua32.payload(text)
	for index = 0, #text - 1 do target[index] = strings.byte_at(source, index) end
end

local reference_kind<const> = function(reference)
	return reference.kind | (reference.nullable and nullable_bit or 0)
end

local write_reference<const> = function(plan, address, reference)
	local target<const>: *managed_type_reference = address
	target.kind = reference_kind(reference)
	if reference.kind == 10 then
		target.detail = plan.address + plan.signature_by_source[reference.signature].offset
	elseif reference.resident_descriptor ~= nil then
		target.detail = plan.address + plan.descriptor_by_source[reference.resident_descriptor].offset
	else target.detail = reference.descriptor or 0 end
end

local write_contract_reference<const> = function(plan, address, reference)
	local name<const> = reference_name(plan, reference)
	local words<const>: *u32 = address
	words[0] = reference_kind(reference)
	words[1] = #name
	write_bytes(address + 8, name)
	return address + 8 + align(#name, 4)
end

function metadata.write(plan, address)
	plan.address = address
	local zero<const>: *u32 = address
	for index = 0, (plan.bytes >> 2) - 1 do zero[index] = 0 end
	for index = 1, #plan.names do
		local name<const> = plan.names[index]
		local target<const>: *rom_string = address + plan.name_offsets[name]
		target.header = 0x10005
		local source<const> = blua32.payload(name)
		local hash<const>: *u32 = strings.rom_read_address(source + 4)
		target.hash = *hash
		target.length = #name
		target.next = 0
		write_bytes(target + 16, name)
	end
	for index = 1, #plan.descriptors do
		local item<const> = plan.descriptors[index]
		local source<const> = item.source
		local target<const>: *managed_type_descriptor = address + item.offset
		target.kind, target.body_bytes, target.alignment = source.kind, source.body_bytes, source.alignment
		target.stride, target.flags, target.reserved, target.element = 0, 0, 0, 0
		target.name = address + item.name
		target.field_count, target.edge_count = #source.fields, #source.edges
		target.fields = #source.fields == 0 and 0 or address + item.fields
		target.edges = #source.edges == 0 and 0 or address + item.edges
		for field_index = 1, #source.fields do
			local field<const> = source.fields[field_index]
			local destination<const>: *managed_field_descriptor = address + item.fields + (field_index - 1) * 16
			local reference<const> = address + item.refs + (field_index - 1) * 8
			destination.name = address + plan.name_offsets[field.name]
			destination.type_ref, destination.offset, destination.flags = reference, field.offset, 0
			write_reference(plan, reference, field.type)
		end
		for edge_index = 1, #source.edges do
			local edge<const> = source.edges[edge_index]
			local destination<const>: *managed_record_edge = address + item.edges + (edge_index - 1) * 8
			destination.offset, destination.kind = edge.offset, edge.kind
		end
	end
	local count<const>: *u32 = address + plan.manifest
	*count = #plan.signatures
	for index = 1, #plan.manifest_order do
		local item<const> = plan.manifest_order[index]
		local source<const> = item.source
		local target<const>: *managed_signature_descriptor = address + item.offset
		local flags<const> = (source.variadic and 1 or 0) | (source.open_results and 2 or 0)
		target.parameter_count, target.result_count, target.effects, target.flags = #source.parameters, #source.results, source.effect_mask, flags
		target.parameters = #source.parameters == 0 and 0 or address + item.parameters
		target.results = #source.results == 0 and 0 or address + item.results
		target.contract, target.contract_bytes = address + item.contract, item.contract_bytes
		local entry<const>: *u32 = address + item.manifest_entry
		entry[0], entry[1], entry[2], entry[3] = 1, #item.name, item.contract_bytes, 0
		write_bytes(entry + 16, item.name)
		local contract<const>: *u32 = target.contract
		contract[0], contract[1], contract[2], contract[3] = source.effect_mask, flags, #source.parameters, #source.results
		local cursor = contract + 16
		for parameter = 1, #source.parameters do
			local reference<const> = source.parameters[parameter]
			write_reference(plan, target.parameters + (parameter - 1) * 8, reference)
			cursor = write_contract_reference(plan, cursor, reference)
		end
		for result = 1, #source.results do
			local reference<const> = source.results[result]
			write_reference(plan, target.results + (result - 1) * 8, reference)
			cursor = write_contract_reference(plan, cursor, reference)
		end
	end
end

metadata.width = width
metadata.edge_kind = edge_kind
metadata.align = align
return metadata

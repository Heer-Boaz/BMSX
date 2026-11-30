local arena<const> = require('compiler/arena')
local bytecode<const> = require('compiler/bytecode')
local stack_maps<const> = require('compiler/stack_maps')
local isa<const> = require('bmsx/blua32')

local linker<const> = {}

function linker.link(program)
	local protos<const> = program.protos
	local function_record_byte_count<const> = #protos * isa.function_record_size
	local upvalue_byte_count = 0
	local code_byte_count = 0
	local stack_map_byte_count = 0
	local map_sizes<const> = {}
	for index = 1, #protos do
		local proto<const> = protos[index]
		upvalue_byte_count = upvalue_byte_count
			+ #proto.upvalue_records * isa.upvalue_record_size
		local map_size<const> = stack_maps.byte_count(proto.stack_maps)
		map_sizes[index] = map_size
		stack_map_byte_count = stack_map_byte_count + map_size
		code_byte_count = code_byte_count
			+ #proto.instruction_words * isa.instruction_bytes
	end
	local code_byte_offset<const> = (
		function_record_byte_count
		+ upvalue_byte_count
		+ isa.instruction_bytes
		- 1
	) & -isa.instruction_bytes
	local const_pool<const> = program.const_pool
	local function_table_address<const> = arena.allocate(
		code_byte_offset + code_byte_count + stack_map_byte_count,
		const_pool
	)

	local const_relocations<const> = program.const_relocations
	for index = 1, #const_relocations do
		local relocation<const> = const_relocations[index]
		const_pool[relocation.const_index] = function_table_address
			+ (relocation.proto_index - 1) * isa.function_record_size
	end

	local upvalue_record: *u32 = function_table_address
		+ function_record_byte_count
	local code_address = function_table_address + code_byte_offset
	local stack_map_address = code_address + code_byte_count
	for index = 1, #protos do
		local proto<const> = protos[index]
		local upvalue_records<const> = proto.upvalue_records
		local proto_upvalue_address<const> = upvalue_record
		for upvalue_index = 1, #upvalue_records do
			local record<const> = upvalue_records[upvalue_index]
			local word = record.index
			if record.in_stack then
				word = word | isa.upvalue_in_stack_mask
			end
			*upvalue_record = word
			upvalue_record = upvalue_record + isa.upvalue_record_size
		end
		local instruction_words<const> = proto.instruction_words
		local proto_code_byte_count<const> = #instruction_words * isa.instruction_bytes
		local function_record<const>: *u32 = function_table_address
			+ (index - 1) * isa.function_record_size
		function_record[isa.function_code_address_word_index] = code_address
		function_record[isa.function_code_byte_count_word_index] = proto_code_byte_count
		function_record[isa.function_num_params_word_index] = proto.parameter_count
		function_record[isa.function_max_stack_word_index] = proto.max_stack
		function_record[isa.function_flags_word_index] = proto.is_vararg and isa.function_vararg_flag or 0
		function_record[isa.function_upvalue_table_address_word_index] = proto_upvalue_address
		function_record[isa.function_upvalue_count_word_index] = #upvalue_records
		local map_size<const> = map_sizes[index]
		if map_size == 0 then
			function_record[isa.function_stack_map_address_word_index] = 0
		else
			function_record[isa.function_stack_map_address_word_index] = stack_map_address
			stack_maps.write(proto.stack_maps, stack_map_address)
			stack_map_address = stack_map_address + map_size
		end
		bytecode.write_words(instruction_words, code_address)
		code_address = code_address + proto_code_byte_count
	end

	local root_function_address<const> = function_table_address
		+ (program.root_proto_index - 1) * isa.function_record_size
	return root_function_address, const_pool
end

return linker

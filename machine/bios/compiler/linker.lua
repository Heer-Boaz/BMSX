module<const>
local arena<const> = require('compiler/arena')
local bytecode<const> = require('compiler/bytecode')
local isa<const> = require('bmsx/blua32')

local linker<const> = {}

function linker.link(program)
	local protos<const> = program.protos
	local function_record_byte_count<const> = #protos * isa.function_record_size
	local upvalue_byte_count = 0
	local code_byte_count = 0
	for index = 1, #protos do
		local proto<const> = protos[index]
		upvalue_byte_count = upvalue_byte_count
			+ #proto.upvalue_records * isa.upvalue_record_size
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
		code_byte_offset + code_byte_count,
		const_pool
	)

	local upvalue_record: *u32 = function_table_address
		+ function_record_byte_count
	local code_address = function_table_address + code_byte_offset
	for index = 1, #protos do
		local proto<const> = protos[index]
		if index > 1 then
			const_pool[proto.address_slot] = function_table_address + (index - 1) * isa.function_record_size
		end
		local upvalue_records<const> = proto.upvalue_records
		local proto_upvalue_address<const> = upvalue_record
		for upvalue_index = 1, #upvalue_records do
			local record<const> = upvalue_records[upvalue_index]
			local word = record.index
			if record.in_stack then
				word = word | isa.upvalue_in_stack_mask
			end
			if record.immutable then word = word | isa.upvalue_immutable_mask end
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
		function_record[isa.function_flags_word_index] = proto.vararg and isa.function_vararg or 0
		function_record[isa.function_upvalue_table_address_word_index] = proto_upvalue_address
		function_record[isa.function_upvalue_count_word_index] = #upvalue_records
		-- As in ROM, K is local to this prototype. The chunk's final capture
		-- holds the dense pool, immutable once all child addresses are linked.
		function_record[isa.function_constant_base_word_index] = proto.constant_base
		function_record[isa.function_constant_count_word_index] = proto.constant_count
		bytecode.write_instruction_words(instruction_words, code_address)
		code_address = code_address + proto_code_byte_count
	end

	return function_table_address, const_pool
end

return linker

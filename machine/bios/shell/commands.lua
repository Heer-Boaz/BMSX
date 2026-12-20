local terminal<const> = require('tty/terminal')
local layout<const> = require('tty/layout')
local source_location<const> = require('shell/source_location')

local byte<const> = __bmsx_string_byte
local value_type<const> = __bmsx_type
local frame_header<const> = __bmsx_frame_header

local monitor_commands<const> = {}
local system_control<const>: *word = 0x0801034c

local command_not_found<const> = 0xffffffff
local producer_unknown<const> = 0xfffffffe
local producer_usage<const> = 0xfffffffd
local producer_none<const> = 0xfffffffc
local system_reset<const> = 0x00000001
local row_done<const> = 1
local row_more<const> = 2
local action_none<const> = 0
local action_output<const> = 1
local action_clear<const> = 2
local action_continue<const> = 3
local action_evaluate<const> = 4
local fault_section_registers<const> = 0
local fault_section_source<const> = 1

local palette_text<const> = terminal.palette_text
local palette_error<const> = terminal.palette_error
local palette_accent<const> = terminal.palette_accent
local terminal_column_capacity<const> = layout.columns
local ascii_space<const> = 32
local ascii_double_quote<const> = 34
local ascii_single_quote<const> = 39
local ascii_minus<const> = 45
local ascii_backslash<const> = 92
local ascii_digit_0<const> = 48
local ascii_digit_9<const> = 57
local ascii_upper_a<const> = 65
local ascii_upper_f<const> = 70
local ascii_lower_a<const> = 97
local ascii_lower_f<const> = 102
local ascii_lower_z<const> = 122

local command_clear<const> = 1
local command_fault<const> = 2
local command_help<const> = 3
local command_memory<const> = 4
local command_reboot<const> = 5
local command_registers<const> = 6
local command_continue<const> = 7
local command_lua<const> = 8
local command_frames<const> = 9

local cause_code_mask<const> = 0x0000007c
local cause_nmi<const> = 0x00010000
local exception_code_address_error_load<const> = 4
local exception_code_address_error_store<const> = 5
local exception_code_instruction_bus_error<const> = 6
local exception_code_data_bus_error<const> = 7
local exception_code_reserved_instruction<const> = 10
local exception_code_coprocessor_unusable<const> = 11
local exception_code_trap<const> = 13
local exception_nmi<const> = 0xfffffffb
local exception_unknown<const> = 0xfffffffa

struct monitor_command
	name: string
	usage: string
	description: string
	kind: u8
end

rodata command_registry: monitor_command[] = {
	{ name = 'CLS', usage = 'CLS', description = 'CLEAR TERMINAL OUTPUT', kind = command_clear },
	{ name = 'CONT', usage = 'CONT', description = 'RESUME CART AT EPC', kind = command_continue },
	{ name = 'FAULT', usage = 'FAULT [CLEAR]', description = 'SHOW OR CLEAR SAVED FAULT STATE', kind = command_fault },
	{ name = 'FRAMES', usage = 'FRAMES', description = 'STOPPED PHYSICAL FRAMES', kind = command_frames },
	{ name = 'HELP', usage = 'HELP [COMMAND]', description = 'LIST COMMANDS OR SHOW HELP', kind = command_help },
	{ name = 'LUA', usage = 'LUA [--SESSION | --FRAME INDEX] <SOURCE>', description = 'FRAME: pc reg(i) upvalue(i) setreg(i,v) setupvalue(i,v)', kind = command_lua },
	{ name = 'MEM', usage = 'MEM <HEX ADDRESS> [WORDS]', description = 'READ MEMORY WORDS', kind = command_memory },
	{ name = 'REBOOT', usage = 'REBOOT', description = 'RESET THE MACHINE', kind = command_reboot },
	{ name = 'REGS', usage = 'REGS', description = 'SHOW CP0 AND IRQ STATE', kind = command_registers },
}

struct monitor_exception
	code: u8
	mnemonic: string
	description: string
	has_bad_address: u8
end

rodata exception_registry: monitor_exception[] = {
	{ code = exception_code_address_error_load, mnemonic = 'ADEL', description = 'ADDRESS ERROR LOAD', has_bad_address = 1 },
	{ code = exception_code_address_error_store, mnemonic = 'ADES', description = 'ADDRESS ERROR STORE', has_bad_address = 1 },
	{ code = exception_code_instruction_bus_error, mnemonic = 'IBE', description = 'INSTRUCTION BUS ERROR', has_bad_address = 0 },
	{ code = exception_code_data_bus_error, mnemonic = 'DBE', description = 'DATA BUS ERROR', has_bad_address = 0 },
	{ code = exception_code_reserved_instruction, mnemonic = 'RI', description = 'RESERVED INSTRUCTION', has_bad_address = 0 },
	{ code = exception_code_coprocessor_unusable, mnemonic = 'CPU', description = 'COPROCESSOR UNUSABLE', has_bad_address = 0 },
	{ code = exception_code_trap, mnemonic = 'TRAP', description = 'LUA RUNTIME FAULT', has_bad_address = 0 },
}

bss monitor_command_producer: word
bss monitor_command_cursor: word
bss monitor_command_text_offset: word
bss monitor_command_value: word
bss monitor_command_address: word
bss monitor_command_remaining: word
bss monitor_command_columns: word
bss monitor_retained_frames: word
bss monitor_command_fault_section: word
bss monitor_completion_commands: word[#command_registry]
bss monitor_completion_start: word
bss monitor_entry_status: word
bss monitor_entry_cause: word
bss monitor_entry_epc: word
bss monitor_entry_bad_address: word
bss monitor_entry_lua_fault_reason: word
bss monitor_entry_irq_mask: word
bss monitor_entry_has_bad_address: word
bss monitor_entry_has_lua_fault_reason: word
bss monitor_fault_valid: word
bss monitor_fault_status: word
bss monitor_fault_cause: word
bss monitor_fault_epc: word
bss monitor_fault_bad_address: word
bss monitor_fault_lua_fault_reason: word
bss monitor_fault_irq_mask: word
bss monitor_fault_exception: word
bss monitor_fault_has_bad_address: word
bss monitor_fault_has_lua_fault_reason: word

local monitor_entry_lua_fault_message
local monitor_fault_lua_fault_message

monitor_commands.action_none = action_none
monitor_commands.action_output = action_output
monitor_commands.action_clear = action_clear
monitor_commands.action_continue = action_continue
monitor_commands.action_evaluate = action_evaluate
monitor_commands.row_done = row_done
monitor_commands.row_more = row_more

local uppercase<const> = function(code)
	if code >= ascii_lower_a and code <= ascii_lower_z then
		return code - (ascii_lower_a - ascii_upper_a)
	end
	return code
end

local skip_spaces<const> = function(line, index, length)
	local source<const>: *u8 = line
	while index < length and source[index] == ascii_space do
		index = index + 1
	end
	return index
end

local command_at<const> = function(line, start_index, length)
	local source<const>: *u8 = line
	for command = 0, #command_registry - 1 do
		local name<const> = command_registry[command].name
		if #name == length then
			local matches = true
			for index = 0, length - 1 do
				if uppercase(source[start_index + index]) ~= byte(name, index + 1) then
					matches = false
					break
				end
			end
			if matches then
				return command
			end
		end
	end
	return command_not_found
end

local command_span<const> = function(line, length)
	local source<const>: *u8 = line
	local start_index<const> = skip_spaces(source, 0, length)
	local end_index = start_index
	while end_index < length and source[end_index] ~= ascii_space do
		end_index = end_index + 1
	end
	return command_at(source, start_index, end_index - start_index), end_index
end

local matches_prefix<const> = function(name, line, start_index, length)
	local source<const>: *u8 = line
	if #name < length then
		return false
	end
	for index = 0, length - 1 do
		if byte(name, index + 1) ~= uppercase(source[start_index + index]) then
			return false
		end
	end
	return true
end

local completion_match<const> = function(name, line, start_index, length, capacity)
	return start_index + #name <= capacity and matches_prefix(name, line, start_index, length)
end

local completion_start<const> = function(line, length, cursor)
	if cursor ~= length then
		return -1
	end
	local source<const>: *u8 = line
	local start_index<const> = skip_spaces(source, 0, cursor)
	for index = start_index, cursor - 1 do
		if source[index] == ascii_space then
			return -1
		end
	end
	return start_index
end

local inline_completion_at<const> = function(line, length, cursor, capacity)
	local start_index<const> = completion_start(line, length, cursor)
	if start_index < 0 or start_index == cursor then
		return command_not_found, 0, 0
	end
	local prefix_length<const> = cursor - start_index
	for command = 0, #command_registry - 1 do
		if completion_match(command_registry[command].name, line, start_index, prefix_length, capacity) then
			return command, start_index, prefix_length
		end
	end
	return command_not_found, 0, 0
end

local hex_digit<const> = function(code)
	if code >= ascii_digit_0 and code <= ascii_digit_9 then
		return code - ascii_digit_0
	end
	if code >= ascii_upper_a and code <= ascii_upper_f then
		return code - ascii_upper_a + 10
	end
	if code >= ascii_lower_a and code <= ascii_lower_f then
		return code - ascii_lower_a + 10
	end
	return -1
end

local parse_hex<const> = function(line, index, length)
	local source<const>: *u8 = line
	index = skip_spaces(source, index, length)
	if index + 1 < length and source[index] == ascii_digit_0 and uppercase(source[index + 1]) == 88 then
		index = index + 2
	end
	local value = 0
	local digits = 0
	while index < length and source[index] ~= ascii_space do
		local digit<const> = hex_digit(source[index])
		if digit < 0 then
			return 0, index, 0
		end
		value = (value << 4) | digit
		digits = digits + 1
		index = index + 1
	end
	return value & 0xffffffff, index, digits
end

local parse_count<const> = function(line, index, length)
	local source<const>: *u8 = line
	index = skip_spaces(source, index, length)
	local base = 10
	if index + 1 < length and source[index] == ascii_digit_0 and uppercase(source[index + 1]) == 88 then
		base = 16
		index = index + 2
	end
	local value = 0
	local digits = 0
	while index < length and source[index] ~= ascii_space do
		local digit<const> = hex_digit(source[index])
		if digit < 0 or digit >= base then
			return 0, index, 0
		end
		value = value * base + digit
		digits = digits + 1
		index = index + 1
	end
	return value, index, digits
end

local clear_row<const> = function(row)
	local target<const>: *u16 = row
	for column = 0, terminal_column_capacity - 1 do
		target[column] = 0
	end
end

local write_text<const> = function(row, column, text, palette)
	local target<const>: *u16 = row
	local columns<const> = *monitor_command_columns
	local index = 1
	while index <= #text and column < columns do
		target[column] = byte(text, index) | (palette << 8)
		column = column + 1
		index = index + 1
	end
	return column
end

local write_text_slice<const> = function(row, column, text, offset, palette)
	local target<const>: *u16 = row
	local columns<const> = *monitor_command_columns
	while column < columns and offset < #text do
		target[column] = byte(text, offset + 1) | (palette << 8)
		column = column + 1
		offset = offset + 1
	end
	return offset
end

local write_hex<const> = function(row, column, value, palette)
	local target<const>: *u16 = row
	local columns<const> = *monitor_command_columns
	local shift = 28
	while shift >= 0 and column < columns do
		local digit<const> = (value >> shift) & 0x0f
		target[column] = (digit < 10 and ascii_digit_0 + digit or ascii_upper_a + digit - 10) | (palette << 8)
		column = column + 1
		shift = shift - 4
	end
	return column
end

local exception_at<const> = function(cause)
	if (cause & cause_nmi) ~= 0 then
		return exception_nmi
	end
	local code<const> = (cause & cause_code_mask) >> 2
	for exception = 0, #exception_registry - 1 do
		if exception_registry[exception].code == code then
			return exception
		end
	end
	return exception_unknown
end

local start_usage<const> = function(command)
	*monitor_command_producer = producer_usage
	*monitor_command_value = command
	*monitor_command_cursor = 0
	return action_output
end

local arguments_end<const> = function(line, index, length)
	return skip_spaces(line, index, length) == length
end

-- Fault reporting cannot allocate a string or invoke a cart's __tostring.
function monitor_commands.fault_message(value)
	local kind<const> = value_type(value)
	return kind == 'string' and value or kind
end

function monitor_commands.open(status, cause, epc, bad_address, lua_fault_reason, irq_mask, error_value, columns, retained_frames, reporting)
	*monitor_command_columns = columns
	*monitor_retained_frames = retained_frames
	*monitor_entry_status = status
	*monitor_entry_cause = cause
	*monitor_entry_epc = epc
	*monitor_entry_bad_address = bad_address
	*monitor_entry_lua_fault_reason = lua_fault_reason
	*monitor_entry_irq_mask = irq_mask
	local exception<const> = exception_at(cause)
	*monitor_entry_has_bad_address = 0
	*monitor_entry_has_lua_fault_reason = 0
	if exception ~= exception_nmi and exception ~= exception_unknown then
		*monitor_entry_has_bad_address = exception_registry[exception].has_bad_address
		*monitor_entry_has_lua_fault_reason = exception_registry[exception].code == exception_code_trap and 1 or 0
	end
	if *monitor_entry_has_lua_fault_reason ~= 0 then
		monitor_entry_lua_fault_message = monitor_commands.fault_message(error_value)
	else
		monitor_entry_lua_fault_message = nil
	end
	if reporting and exception ~= exception_nmi then
		*monitor_fault_valid = 1
		*monitor_fault_status = status
		*monitor_fault_cause = cause
		*monitor_fault_epc = epc
		*monitor_fault_bad_address = bad_address
		*monitor_fault_lua_fault_reason = lua_fault_reason
		*monitor_fault_irq_mask = irq_mask
		*monitor_fault_exception = exception
		*monitor_fault_has_bad_address = *monitor_entry_has_bad_address
		*monitor_fault_has_lua_fault_reason = *monitor_entry_has_lua_fault_reason
		monitor_fault_lua_fault_message = monitor_entry_lua_fault_message
	end
	*monitor_command_producer = producer_none
	*monitor_command_text_offset = 0
	*monitor_command_fault_section = fault_section_registers
end

function monitor_commands.start_fault()
	if *monitor_fault_valid == 0 then
		return action_none
	end
	local command = 0
	while command_registry[command].kind ~= command_fault do
		command = command + 1
	end
	*monitor_command_producer = command
	*monitor_command_cursor = 0
	*monitor_command_text_offset = 0
	*monitor_command_fault_section = fault_section_registers
	return action_output
end

function monitor_commands.complete(line, length, cursor, capacity)
	local source<const>: *u8 = line
	local matches<const>: *word = monitor_completion_commands
	local start_index<const> = completion_start(source, length, cursor)
	if start_index < 0 then
		return length, cursor, 0, false
	end
	local prefix_length<const> = cursor - start_index
	local first_command = command_not_found
	local common_length = 0
	local match_count = 0
	for command = 0, #command_registry - 1 do
		local name<const> = command_registry[command].name
		if completion_match(name, source, start_index, prefix_length, capacity) then
			matches[match_count] = command
			if match_count == 0 then
				first_command = command
				common_length = #name
			else
				local first_name<const> = command_registry[first_command].name
				local limit = common_length
				if #name < limit then
					limit = #name
				end
				local common = 0
				while common < limit and byte(first_name, common + 1) == byte(name, common + 1) do
					common = common + 1
				end
				common_length = common
			end
			match_count = match_count + 1
		end
	end
	if match_count == 0 then
		return length, cursor, 0, false
	end
	*monitor_completion_start = start_index
	local first_name<const> = command_registry[first_command].name
	local changed = common_length ~= prefix_length
	for index = 0, common_length - 1 do
		local code<const> = byte(first_name, index + 1)
		if source[start_index + index] ~= code then
			changed = true
			source[start_index + index] = code
		end
	end
	local next_length = start_index + common_length
	if match_count == 1 and next_length < capacity then
		source[next_length] = ascii_space
		next_length = next_length + 1
		changed = true
	end
	return next_length, next_length, match_count, changed
end

local lua_option<const> = function(line, first, length)
	local source<const>: *u8 = line
	local last = first
	while last < length and source[last] ~= ascii_space do
		last = last + 1
	end
	local size<const> = last - first
	if size == #'--SESSION' and matches_prefix('--SESSION', source, first, size) then
		return 'session', last
	end
	if size == #'--FRAME' and matches_prefix('--FRAME', source, first, size) then
		return 'frame', last
	end
	return 'cart', first
end

-- Only a monitor option can precede Lua source with two dashes.
local starts_comment<const> = function(line, index, length)
	local command<const>, argument<const> = command_span(line, length)
	if command == command_not_found or command_registry[command].kind ~= command_lua
		or skip_spaces(line, argument, length) ~= index then
		return true
	end
	return lua_option(line, index, length) == 'cart'
end

function monitor_commands.fill_input(row, line, length, cursor, capacity)
	local source<const>: *u8 = line
	local target<const>: *u16 = row
	local quote = 0
	local escaped = false
	for index = 0, length - 1 do
		local code = source[index]
		if quote ~= 0 then
			if escaped then
				escaped = false
			elseif code == ascii_backslash then
				escaped = true
			elseif code == quote then
				quote = 0
			end
		elseif code == ascii_single_quote or code == ascii_double_quote then
			quote = code
		elseif code == ascii_minus and index + 1 < length and source[index + 1] == ascii_minus
			and starts_comment(line, index, length) then
			for rest = index, length - 1 do
				target[rest] = source[rest] | (palette_text << 8)
			end
			return length
		else
			code = uppercase(code)
		end
		target[index] = code | (palette_text << 8)
	end
	local command<const>, _<const>, prefix_length<const> = inline_completion_at(line, length, cursor, capacity)
	if command ~= command_not_found then
		local name<const> = command_registry[command].name
		for index = prefix_length + 1, #name do
			target[length] = byte(name, index) | (terminal.palette_ghost << 8)
			length = length + 1
		end
	end
	return length
end

function monitor_commands.accept_inline_completion(line, length, cursor, capacity)
	local command<const>, start_index<const> = inline_completion_at(line, length, cursor, capacity)
	if command == command_not_found then
		return length, false
	end
	local target<const>: *u8 = line
	local name<const> = command_registry[command].name
	for index = 1, #name do
		target[start_index + index - 1] = byte(name, index)
	end
	local next_length = start_index + #name
	if next_length < capacity then
		target[next_length] = ascii_space
		next_length = next_length + 1
	end
	return next_length, true
end

function monitor_commands.fill_candidates(row, match_count, selected)
	clear_row(row)
	local matches<const>: *word = monitor_completion_commands
	local column = 0
	for ordinal = 0, match_count - 1 do
		local command<const> = matches[ordinal]
		local name<const> = command_registry[command].name
		if column ~= 0 then
			column = write_text(row, column, '  ', palette_text)
		end
		column = write_text(row, column, name, ordinal == selected and palette_accent or palette_text)
	end
end

function monitor_commands.accept_candidate(line, capacity, selected)
	local target<const>: *u8 = line
	local matches<const>: *word = monitor_completion_commands
	local name<const> = command_registry[matches[selected]].name
	local start_index<const> = *monitor_completion_start
	for index = 1, #name do
		target[start_index + index - 1] = byte(name, index)
	end
	local next_length<const> = start_index + #name
	if next_length < capacity then
		target[next_length] = ascii_space
		return next_length + 1
	end
	return next_length
end

function monitor_commands.start(line, length)
	local command<const>, argument_index<const> = command_span(line, length)
	if command == command_not_found then
		if skip_spaces(line, 0, length) == length then
			return action_none
		end
		*monitor_command_producer = producer_unknown
		*monitor_command_cursor = 0
		return action_output
	end

	local entry<const>: *monitor_command = &command_registry[command]
	if entry.kind == command_lua then
		local first = skip_spaces(line, argument_index, length)
		local context<const>, option_end<const> = lua_option(line, first, length)
		local frame_index = 0
		if context == 'frame' then
			local digits
			frame_index, first, digits = parse_count(line, option_end, length)
			if digits == 0 or frame_index >= *monitor_retained_frames then return start_usage(command) end
			first = skip_spaces(line, first, length)
		elseif context == 'session' then
			first = skip_spaces(line, option_end, length)
		end
		if first == length then return start_usage(command) end
		return action_evaluate, first, context, frame_index
	end
	if entry.kind == command_clear then
		if not arguments_end(line, argument_index, length) then
			return start_usage(command)
		end
		return action_clear
	end
	if entry.kind == command_continue then
		if not arguments_end(line, argument_index, length) then
			return start_usage(command)
		end
		return action_continue
	end
	if entry.kind == command_reboot then
		if not arguments_end(line, argument_index, length) then
			return start_usage(command)
		end
		*system_control = system_reset
		return action_none
	end
	if entry.kind == command_fault then
		local index<const> = skip_spaces(line, argument_index, length)
		if index == length then
			if *monitor_fault_valid == 0 then
				return action_none
			end
			*monitor_command_producer = command
			*monitor_command_cursor = 0
			*monitor_command_text_offset = 0
			*monitor_command_fault_section = fault_section_registers
			return action_output
		end
		local argument_end = index
		local source<const>: *u8 = line
		while argument_end < length and source[argument_end] ~= ascii_space do
			argument_end = argument_end + 1
		end
		if argument_end - index ~= #'CLEAR'
			or not matches_prefix('CLEAR', source, index, argument_end - index)
			or not arguments_end(source, argument_end, length) then
			return start_usage(command)
		end
		*monitor_fault_valid = 0
		monitor_fault_lua_fault_message = nil
		source_location.clear()
		return action_none
	end
	if entry.kind == command_registers or entry.kind == command_frames then
		if not arguments_end(line, argument_index, length) then
			return start_usage(command)
		end
		*monitor_command_producer = command
		*monitor_command_cursor = 0
		*monitor_command_text_offset = 0
		return action_output
	end
	if entry.kind == command_help then
		local index<const> = skip_spaces(line, argument_index, length)
		*monitor_command_producer = command
		*monitor_command_cursor = 0
		if index == length then
			*monitor_command_value = command_not_found
			return action_output
		end
		local argument_end = index
		local source<const>: *u8 = line
		while argument_end < length and source[argument_end] ~= ascii_space do
			argument_end = argument_end + 1
		end
		if not arguments_end(source, argument_end, length) then
			return start_usage(command)
		end
		local help_command<const> = command_at(source, index, argument_end - index)
		if help_command == command_not_found then
			*monitor_command_producer = producer_unknown
		else
			*monitor_command_value = help_command
		end
		return action_output
	end

	local address<const>, address_end<const>, address_digits<const> = parse_hex(line, argument_index, length)
	if address_digits == 0 then
		return start_usage(command)
	end
	local count_index<const> = skip_spaces(line, address_end, length)
	local word_count = 16
	if count_index < length then
		local parsed_count<const>, count_end<const>, count_digits<const> = parse_count(line, count_index, length)
		if count_digits == 0 or parsed_count == 0 or not arguments_end(line, count_end, length) then
			return start_usage(command)
		end
		word_count = parsed_count
	end
	*monitor_command_producer = command
	*monitor_command_address = address
	*monitor_command_remaining = word_count
	return action_output
end

function monitor_commands.cancel()
	*monitor_command_producer = producer_none
end

function monitor_commands.next_row(row, thread)
	clear_row(row)
	local producer<const> = *monitor_command_producer
	if producer == producer_unknown then
		write_text(row, 0, 'UNKNOWN COMMAND', palette_error)
		*monitor_command_producer = producer_none
		return row_done
	end
	if producer == producer_usage then
		local command<const>: *monitor_command = &command_registry[*monitor_command_value]
		local column<const> = write_text(row, 0, 'USAGE: ', palette_error)
		write_text(row, column, command.usage, palette_text)
		*monitor_command_producer = producer_none
		return row_done
	end
	local entry<const>: *monitor_command = &command_registry[producer]
	if entry.kind == command_frames then
		local cursor<const> = *monitor_command_cursor
		if cursor == 0 then
			write_text(row, 0, 'INDEX      FUNCTION PC       REGS     UPVALUES (HEX)', palette_accent)
			*monitor_command_cursor = 1
			if *monitor_retained_frames == 0 then
				*monitor_command_producer = producer_none
				return row_done
			end
			return row_more
		end
		local index<const> = *monitor_retained_frames - cursor
		local address<const>, pc<const>, _<const>, _<const>, _<const>, _<const>, _<const>,
			registers<const>, upvalues<const> = frame_header(thread, index)
		local column = write_text(row, 0, '0x', palette_accent)
		column = write_hex(row, column, index, palette_accent)
		column = write_hex(row, column + 1, address, palette_text)
		column = write_hex(row, column + 1, pc, palette_text)
		column = write_hex(row, column + 1, registers, palette_text)
		write_hex(row, column + 1, upvalues, palette_text)
		*monitor_command_cursor = cursor + 1
		if index == 0 then
			*monitor_command_producer = producer_none
			return row_done
		end
		return row_more
	end
	if entry.kind == command_fault or entry.kind == command_registers then
		if entry.kind == command_fault and *monitor_command_fault_section == fault_section_source then
			if source_location.next_row(row, *monitor_command_columns, palette_accent) then
				*monitor_command_producer = producer_none
				return row_done
			end
			return row_more
		end
		local cursor<const> = *monitor_command_cursor
		local register_cursor = cursor
		local column = 0
		local status = *monitor_entry_status
		local cause = *monitor_entry_cause
		local epc = *monitor_entry_epc
		local bad_address = *monitor_entry_bad_address
		local lua_fault_reason = *monitor_entry_lua_fault_reason
		local irq_mask = *monitor_entry_irq_mask
		local has_bad_address = *monitor_entry_has_bad_address
		local has_lua_fault_reason = *monitor_entry_has_lua_fault_reason
		if entry.kind == command_fault and cursor == 0 then
			column = write_text(row, 0, 'EXCEPTION ', palette_accent)
			local exception<const> = *monitor_fault_exception
			if exception == exception_unknown then
				write_text(row, column, 'RESERVED', palette_text)
			else
				local definition<const>: *monitor_exception = &exception_registry[exception]
				column = write_text(row, column, definition.mnemonic, palette_text)
				column = write_text(row, column, '  ', palette_text)
				write_text(row, column, definition.description, palette_text)
			end
		else
			if entry.kind == command_fault then
				status = *monitor_fault_status
				cause = *monitor_fault_cause
				epc = *monitor_fault_epc
				bad_address = *monitor_fault_bad_address
				lua_fault_reason = *monitor_fault_lua_fault_reason
				irq_mask = *monitor_fault_irq_mask
				has_bad_address = *monitor_fault_has_bad_address
				has_lua_fault_reason = *monitor_fault_has_lua_fault_reason
				register_cursor = cursor - 1
				if register_cursor >= 2 and has_bad_address == 0 and has_lua_fault_reason == 0 then
					register_cursor = register_cursor + 1
				end
			end
			if register_cursor == 0 then
				column = write_text(row, 0, 'CAUSE   ', palette_accent)
				write_hex(row, column, cause, palette_text)
			elseif register_cursor == 1 then
				column = write_text(row, 0, 'EPC     ', palette_accent)
				write_hex(row, column, epc, palette_text)
			elseif register_cursor == 2 then
				if has_lua_fault_reason ~= 0 then
					local message = monitor_entry_lua_fault_message
					if entry.kind == command_fault then
						message = monitor_fault_lua_fault_message
					end
					local text_offset<const> = *monitor_command_text_offset
					if text_offset == 0 then
						column = write_text(row, 0, 'LUA     ', palette_accent)
						column = write_hex(row, column, lua_fault_reason, palette_text)
						local target<const>: *u16 = row
						target[column] = ascii_space | (palette_text << 8)
						column = column + 1
					end
					local next_text_offset<const> = write_text_slice(
						row,
						column,
						message,
						text_offset,
						palette_error)
					*monitor_command_text_offset = next_text_offset
					if next_text_offset < #message then
						return row_more
					end
					*monitor_command_text_offset = 0
				else
					column = write_text(row, 0, 'BADADDR ', palette_accent)
					write_hex(row, column, bad_address, palette_text)
				end
			elseif register_cursor == 3 then
				column = write_text(row, 0, 'STATUS  ', palette_accent)
				write_hex(row, column, status, palette_text)
			else
				column = write_text(row, 0, 'IRQMASK ', palette_accent)
				write_hex(row, column, irq_mask, palette_text)
			end
		end
		*monitor_command_cursor = cursor + 1
		if entry.kind == command_fault and register_cursor == 4 then
			if source_location.begin_output() then
				*monitor_command_fault_section = fault_section_source
				return row_more
			end
			*monitor_command_producer = producer_none
			return row_done
		end
		if entry.kind == command_registers and cursor == 4 then
			*monitor_command_producer = producer_none
			return row_done
		end
		return row_more
	end
	if entry.kind == command_help then
		local selected<const> = *monitor_command_value
		local cursor<const> = *monitor_command_cursor
		if selected ~= command_not_found then
			local selected_command<const>: *monitor_command = &command_registry[selected]
			if cursor == 0 then
				local column<const> = write_text(row, 0, 'USAGE: ', palette_accent)
				write_text(row, column, selected_command.usage, palette_text)
				*monitor_command_cursor = 1
				return row_more
			end
			write_text(row, 0, selected_command.description, palette_text)
			*monitor_command_producer = producer_none
			return row_done
		end
		if cursor == 0 then
			write_text(row, 0, 'COMMAND  DESCRIPTION', palette_accent)
			*monitor_command_cursor = 1
			return row_more
		end
		local command<const>: *monitor_command = &command_registry[cursor - 1]
		write_text(row, 0, command.name, palette_accent)
		write_text(row, 9, command.description, palette_text)
		*monitor_command_cursor = cursor + 1
		if cursor == #command_registry then
			*monitor_command_producer = producer_none
			return row_done
		end
		return row_more
	end

	local address: *word = *monitor_command_address
	local remaining = *monitor_command_remaining
	local column<const> = write_hex(row, 0, address, palette_accent)
	local target<const>: *u16 = row
	target[column] = 58 | (palette_accent << 8)
	local output_column = column + 1
	local words = 4
	if remaining < words then
		words = remaining
	end
	for index = 0, words - 1 do
		target[output_column] = ascii_space | (palette_text << 8)
		output_column = write_hex(target, output_column + 1, *address, palette_text)
		address = address + 4
	end
	remaining = remaining - words
	*monitor_command_address = address
	*monitor_command_remaining = remaining
	if remaining == 0 then
		*monitor_command_producer = producer_none
		return row_done
	end
	return row_more
end

return monitor_commands

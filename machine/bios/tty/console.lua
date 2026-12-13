-- The console device: what print writes to. Text goes to the system print port
-- and into a history ring; a display drains the ring when it is ready to show it.
local byte<const> = __bmsx_string_byte
local read_utf8<const> = require('utf8/read').read
local console<const> = {}

local system_print_char<const>: *word = 0x08010230
local system_print_flush<const>: *word = 0x08010234
local history_capacity<const> = 8192
local history_mask<const> = history_capacity - 1
local ascii_newline<const> = 10
local replacement_glyph<const> = 63

bss console_history: u8[history_capacity]
bss console_history_read_index: word
bss console_history_byte_count: word

function console.write(text)
	local history<const>: *u8 = console_history
	local read_index = *console_history_read_index
	local count = *console_history_byte_count
	local index = 1
	local last<const> = #text
	while index <= last do
		local code = byte(text, index)
		if code < 0x80 then index = index + 1
		else code, index = read_utf8(text, index, last) end
		if count == history_capacity then
			read_index = (read_index + 1) & history_mask
			count = count - 1
		end
		history[(read_index + count) & history_mask] = code <= 0xff and code or replacement_glyph
		count = count + 1
		*system_print_char = code
	end
	*console_history_read_index = read_index
	*console_history_byte_count = count
end

function console.end_line()
	local history<const>: *u8 = console_history
	local read_index = *console_history_read_index
	local count = *console_history_byte_count
	if count == history_capacity then
		read_index = (read_index + 1) & history_mask
		count = count - 1
		*console_history_read_index = read_index
	end
	history[(read_index + count) & history_mask] = ascii_newline
	*console_history_byte_count = count + 1
	*system_print_flush = 1
end

-- Hand every code in the history to sink(code, argument), oldest first.
function console.drain(sink, argument)
	local history<const>: *u8 = console_history
	local read_index = *console_history_read_index
	local count = *console_history_byte_count
	while count ~= 0 do
		sink(history[read_index], argument)
		read_index = (read_index + 1) & history_mask
		count = count - 1
	end
	*console_history_read_index = read_index
	*console_history_byte_count = 0
end

return console

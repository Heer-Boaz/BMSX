-- The console on the screen: shows on the terminal what was printed, and writes
-- the monitor's own lines to the print port and the terminal together.
local console<const> = require('tty/console')
local terminal<const> = require('tty/terminal')

local byte<const> = __bmsx_string_byte
local read_utf8<const> = require('utf8/read').read
local display<const> = {}

local system_print_char<const>: *word = 0x08010230
local system_print_flush<const>: *word = 0x08010234
local palette_text<const> = terminal.palette_text
local write_code<const> = terminal.write_code
local ascii_newline<const> = 10
local ascii_space<const> = 32
local replacement_glyph<const> = 63

-- Show everything printed since the last flush.
function display.flush()
	console.drain(write_code, palette_text)
end

function display.write_line(text, palette)
	local index = 1
	local last<const> = #text
	while index <= last do
		local code = byte(text, index)
		if code < 0x80 then index = index + 1
		else code, index = read_utf8(text, index, last) end
		*system_print_char = code
		terminal.write_code(code <= 0xff and code or replacement_glyph, palette)
	end
	*system_print_flush = 1
	terminal.write_code(ascii_newline, palette)
end

function display.write_row(row)
	local source<const>: *u16 = row
	local last_column = terminal.columns - 1
	while last_column >= 0 and source[last_column] == 0 do
		last_column = last_column - 1
	end
	for column = 0, last_column do
		local code<const> = source[column] & 0xff
		*system_print_char = code ~= 0 and code or ascii_space
	end
	*system_print_flush = 1
	terminal.append_row(row)
end

return display

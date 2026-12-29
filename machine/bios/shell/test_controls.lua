-- The controls on the test screen: the buttons that work the screen, and a row for each pad and
-- one for the keyboard on which everything that is held lights up.
local terminal<const> = require('tty/terminal')

local test_controls<const> = {}
local key_words<const>: *word = 0x0800006c
local pad_words<const>: *word = 0x0800009c
local pad_stride<const> = 7
local pad_count<const> = 4
-- The host keeps SELECT for its own shortcuts.
local button_start<const> = 0x0200
local button_right<const> = 0x8000
local key_enter<const> = 0x0100
local key_tab<const> = 0x0800
-- Below and to the right of the place where the rows are shown.
local key_row<const> = pad_count
local value_column<const> = 5
local shown_key_count<const> = 9

test_controls.next = 1
test_controls.start = 2

-- By pad button bit.
local button_labels<const> = { 'A', 'B', 'X', 'Y', 'LB', 'RB', 'LT', 'RT', 'SE', 'ST', 'LS', 'RS', '\x18', '\x19', '\x1b', '\x1a' }
rodata button_columns: u8[16] = { 8, 9, 10, 11, 13, 16, 19, 22, 25, 28, 31, 34, 0, 2, 4, 6 }

bss held_controls: word
bss shown_buttons: word[pad_count]
bss shown_keys: word[8]

-- What is held now does not count as pressed until it was released.
function test_controls.open()
	*held_controls = test_controls.next | test_controls.start
end

-- The controls that went down since the last call.
function test_controls.pressed()
	local held = 0
	for pad = 0, pad_count - 1 do
		local buttons<const> = pad_words[pad * pad_stride]
		if (buttons & button_right) ~= 0 then held = held | test_controls.next end
		if (buttons & button_start) ~= 0 then held = held | test_controls.start end
	end
	if (key_words[1] & key_tab) ~= 0 then held = held | test_controls.next end
	if (key_words[1] & key_enter) ~= 0 then held = held | test_controls.start end
	local pressed<const> = held & ~*held_controls
	*held_controls = held
	return pressed
end

-- Show the changed buttons on a line, those in `buttons` lit up.
function test_controls.show_buttons(row, column, buttons, changed)
	for bit = 0, 15 do
		if (changed & (1 << bit)) ~= 0 then
			terminal.write_at(row, column + button_columns[bit], button_labels[bit + 1],
				(buttons & (1 << bit)) ~= 0 and terminal.palette_text or terminal.palette_ghost)
		end
	end
end

local show_pad<const> = function(row, column, pad, buttons, changed)
	test_controls.show_buttons(row + pad, column + value_column, buttons, changed)
	shown_buttons[pad] = buttons
end

-- The held keys, by their key code.
local show_keys<const> = function(row, column)
	local shown = 0
	for usage = 0, 255 do
		if (key_words[usage >> 5] & (1 << (usage & 31))) ~= 0 and shown < shown_key_count then
			terminal.write_at(row + key_row, column + value_column + shown * 4, string.format('%02XH', usage), terminal.palette_text)
			shown = shown + 1
		end
	end
	for index = shown, shown_key_count - 1 do
		terminal.write_at(row + key_row, column + value_column + index * 4, '   ', terminal.palette_text)
	end
	for index = 0, 7 do
		shown_keys[index] = key_words[index]
	end
end

function test_controls.show(row, column)
	for pad = 0, pad_count - 1 do
		terminal.write_at(row + pad, column, string.format('PAD%d', pad + 1), terminal.palette_accent)
		show_pad(row, column, pad, pad_words[pad * pad_stride], 0xffff)
	end
	terminal.write_at(row + key_row, column, 'KEYS', terminal.palette_accent)
	show_keys(row, column)
end

function test_controls.update(row, column)
	for pad = 0, pad_count - 1 do
		local buttons<const> = pad_words[pad * pad_stride]
		if buttons ~= shown_buttons[pad] then
			show_pad(row, column, pad, buttons, buttons ~ shown_buttons[pad])
		end
	end
	for index = 0, 7 do
		if key_words[index] ~= shown_keys[index] then
			show_keys(row, column)
			return
		end
	end
end

return test_controls

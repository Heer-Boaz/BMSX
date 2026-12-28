-- The test screen: it runs every test once, holds the last picture, and then shows the picture
-- that is asked for. Each result is a checksum that is the same on every correct machine. It
-- also goes to the print port, so a run without a display can be compared line by line.
local terminal<const> = require('tty/terminal')
local test_controls<const> = require('shell/test_controls')
local test_cpu<const> = require('shell/test_cpu')
local test_picture<const> = require('shell/test_picture')
local test_tone<const> = require('shell/test_tone')

local test_screen<const> = {}
local text_column<const> = test_picture.panel_column + 2
local result_row<const> = test_picture.panel_row + 3
local controls_row<const> = test_picture.panel_row + 8
local hint_row<const> = test_picture.panel_row + 14
local column_width<const> = 21
local value_offset<const> = 10
local frames_per_test<const> = 25

-- Pictures 1 to 5, then the others.
local test_names<const> = { 'LINES', 'RECTANGLE', 'SHADING', 'TEXTURE', 'BLENDING', 'INTEGER', 'FLOAT', 'SOUND' }
local test_integer<const> = 6
local test_float<const> = 7
local test_sound<const> = 8

bss test_bootable: word
bss test_frame: word
bss test_picture_number: word
bss test_sounding: word
bss test_leaving: word

local show_name<const> = function(test, palette)
	local index<const> = test - 1
	terminal.write_at(result_row + (index >> 1), text_column + (index & 1) * column_width, test_names[test], palette)
end

local report<const> = function(test, value)
	local index<const> = test - 1
	local text<const> = string.format('%08XH', value)
	print(test_names[test] .. ' ' .. text)
	terminal.write_at(result_row + (index >> 1), text_column + (index & 1) * column_width + value_offset, text, terminal.palette_text)
end

local run_picture<const> = function(number)
	if *test_picture_number ~= 0 then
		show_name(*test_picture_number, terminal.palette_ghost)
	end
	*test_picture_number = number
	show_name(number, terminal.palette_accent)
	test_picture.draw(number)
	report(number, test_picture.checksum())
end

-- A tune that is still playing, such as the boot screen's, is the same one.
local play_tone<const> = function()
	*test_sounding = 1
	show_name(test_sound, terminal.palette_accent)
	if test_tone.idle() then
		test_tone.play()
	end
end

function test_screen.open(bootable)
	*test_bootable = bootable
	*test_frame = 0
	*test_picture_number = 0
	*test_sounding = 0
	*test_leaving = 0
	print('TEST SCREEN')
	terminal.write_at(test_picture.panel_row + 1, text_column, 'TEST SCREEN', terminal.palette_text)
	for test = 1, #test_names do
		show_name(test, terminal.palette_ghost)
	end
	test_controls.show(controls_row, text_column)
	terminal.write_at(hint_row, text_column, bootable ~= 0 and 'SELECT/TAB: NEXT   START/ENTER: BOOT' or 'SELECT/TAB: NEXT', terminal.palette_ghost)
end

-- One frame of the test screen. Returns whether the cartridge can start.
function test_screen.update(pressed)
	if (pressed & test_controls.start) ~= 0 and *test_bootable ~= 0 then
		*test_leaving = 1
	end
	if *test_sounding ~= 0 and test_tone.idle() then
		*test_sounding = 0
		show_name(test_sound, terminal.palette_ghost)
		report(test_sound, test_tone.checksum())
	end
	-- The cartridge gets a silent APU.
	if *test_leaving ~= 0 then
		return test_tone.idle()
	end
	local frame<const> = *test_frame
	if frame < frames_per_test * test_picture.count then
		if frame == 0 then
			report(test_integer, test_cpu.integers())
			report(test_float, test_cpu.floats())
			play_tone()
		end
		if frame % frames_per_test == 0 then
			run_picture(frame // frames_per_test + 1)
		end
		*test_frame = frame + 1
	elseif (pressed & test_controls.next) ~= 0 then
		run_picture(*test_picture_number % test_picture.count + 1)
		play_tone()
	end
	test_controls.update(controls_row, text_column)
	return false
end

return test_screen

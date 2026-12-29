-- The test screen: it runs every test once, holds the last picture, and then repeats the
-- pictures and the sound one by one. Each result is a checksum that is the same on every
-- correct machine. It also goes to the print port, so a run without a display can be compared
-- line by line.
local terminal<const> = require('tty/terminal')
local test_controls<const> = require('shell/test_controls')
local test_cpu<const> = require('shell/test_cpu')
local test_picture<const> = require('shell/test_picture')
local test_tone<const> = require('shell/test_tone')

local test_screen<const> = {}
local text_column<const> = test_picture.panel_column + 2
local result_row<const> = test_picture.panel_row + 2
local controls_row<const> = test_picture.panel_row + 8
local hint_row<const> = test_picture.panel_row + 14
local column_width<const> = 21
local value_offset<const> = 10
local frames_per_test<const> = 25

-- The pictures by their number, in the first column, then the others in the second.
local test_names<const> = { 'LINES', 'RECTANGLE', 'SHADING', 'TEXTURE', 'BLENDING', 'INTEGER', 'FLOAT', 'PITCH', 'VOICES', 'REVERB' }
local test_integer<const> = 6
local test_float<const> = 7
local test_pitch<const> = 8
local test_voices<const> = 9
local test_reverb<const> = 10

bss test_bootable: word
bss test_frame: word
bss test_picture_number: word
bss test_sounding: word
bss test_leaving: word

local write_test<const> = function(test, offset, text, palette)
	if test <= test_picture.count then
		terminal.write_at(result_row + test - 1, text_column + offset, text, palette)
	else
		terminal.write_at(result_row + test - 1 - test_picture.count, text_column + column_width + offset, text, palette)
	end
end

local show_name<const> = function(test, palette)
	write_test(test, 0, test_names[test], palette)
end

local report<const> = function(test, value)
	local text<const> = string.format('%08XH', value)
	print(test_names[test] .. ' ' .. text)
	write_test(test, value_offset, text, terminal.palette_text)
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

local show_tone<const> = function(palette)
	for test = test_pitch, test_reverb do
		show_name(test, palette)
	end
end

local await_tone<const> = function()
	*test_sounding = 1
	show_tone(terminal.palette_accent)
end

local play_tone<const> = function()
	if *test_sounding == 0 then
		await_tone()
		test_tone.play()
	end
end

local report_tone<const> = function()
	*test_sounding = 0
	show_tone(terminal.palette_ghost)
	print(string.format('SOUND LATE %d DROPPED %d FAULT %d', test_tone.errors()))
	report(test_pitch, test_tone.pitch())
	local voices = 0
	for part = 1, #test_tone.part_names do
		local recording<const> = test_tone.recording(part)
		print(string.format('VOICES %s %08XH', test_tone.part_names[part], recording))
		voices = voices * 31 + recording
	end
	report(test_voices, voices)
	report(test_reverb, test_tone.reverb())
	test_tone.close()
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
	terminal.write_at(hint_row, text_column, bootable ~= 0 and 'RIGHT/TAB: NEXT   START/ENTER: BOOT' or 'RIGHT/TAB: NEXT', terminal.palette_ghost)
end

-- One frame of the test screen. Returns whether the cartridge can start.
function test_screen.update(pressed)
	if (pressed & test_controls.start) ~= 0 and *test_bootable ~= 0 then
		*test_leaving = 1
	end
	if *test_sounding ~= 0 and test_tone.idle() then
		report_tone()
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
			-- With a cartridge the boot screen has started the tune.
			if *test_bootable ~= 0 then
				await_tone()
			else
				play_tone()
			end
		end
		if frame % frames_per_test == 0 then
			run_picture(frame // frames_per_test + 1)
		end
		*test_frame = frame + 1
	elseif (pressed & test_controls.next) ~= 0 then
		-- The sound comes after the last picture.
		if *test_picture_number < test_picture.count then
			run_picture(*test_picture_number + 1)
		else
			show_name(*test_picture_number, terminal.palette_ghost)
			*test_picture_number = 0
			play_tone()
		end
	end
	test_controls.update(controls_row, text_column)
	return false
end

return test_screen

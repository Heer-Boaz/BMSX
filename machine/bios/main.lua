module<entry>
-- BMSX system boot firmware

require('library')

local dma_transfer<const> = require('kernel/dma')
local gx_gpu<const> = require('gpu/gpu')
local assets<const> = require('system_assets')
local interrupts<const> = require('kernel/interrupts')
local monitor<const> = require('shell/monitor')
local test_controls<const> = require('shell/test_controls')
local test_picture<const> = require('shell/test_picture')
local test_screen<const> = require('shell/test_screen')
local test_tone<const> = require('shell/test_tone')
require('shell/repl')
local terminal<const> = require('tty/terminal')
local terminal_layout<const> = require('tty/layout')
local vblank<const> = require('kernel/vblank')

local irq_mask<const>: *word = 0x08000008

local cart_rom_magic<const> = 0x58534d42
local cart_rom_boot_header_size<const> = 52
local cart_rom_magic_index<const> = 0
local cart_rom_header_size_index<const> = 1
local cart_manifest_offset_index<const> = 2
local cart_manifest_length_index<const> = 3
local cart_blua32_image_index<const> = 8
local cart_blua32_startup_index<const> = 10
local cart_status<const>: *word = 0x08010420
local cart_fault<const>: *word = 0x08010424
local cart_fault_address<const>: *word = 0x08010428
local cart_rom_byte_count<const>: *word = 0x08010444
local cart_rom<const>: *word = 0x10000000
local cart_manifest_buttons_index<const> = 0
local cart_manifest_title_offset<const> = 12
local irq_vblank<const> = 0x0004
local irq_dma_done<const> = 0x0001
local boot_delay_frames<const> = 50
local boot_countdown_frames_per_tenth<const> = 5
local boot_frames_per_picture<const> = boot_delay_frames // test_picture.count
local panel_text_column<const> = test_picture.panel_column + 2
local system_row<const> = test_picture.panel_row + 1
local title_row<const> = test_picture.panel_row + 3
local buttons_row<const> = test_picture.panel_row + 5
local verdict_row<const> = test_picture.panel_row + 7
local detail_row<const> = test_picture.panel_row + 9
local countdown_row<const> = test_picture.panel_row + 9
local hint_row<const> = test_picture.panel_row + 14
local blank_panel_row<const> = string.rep(' ', test_picture.panel_columns)

-- The checks of reset's cart validation, by IO_CART_FAULT code.
local cart_fault_names<const> = {
	'IMAGE HEADER', 'STRING DIRECTORY', 'GLOBAL NAME', 'TEXT',
	'CONSTANT', 'TEMPLATE',
}

bss boot_startup: word
bss boot_frame: word
bss boot_testing: word

function irq(flags)
	interrupts.dispatch(flags)
end

function exception(error_value, interrupted)
	monitor.enter(interrupted, error_value)
end

local clear_panel<const> = function()
	for row = test_picture.panel_row, test_picture.panel_row + test_picture.panel_rows - 1 do
		terminal.write_at(row, test_picture.panel_column, blank_panel_row, terminal.palette_text)
	end
end

local show_line<const> = function(row, text, palette)
	terminal.write_at(row, panel_text_column, text, palette)
end

-- Report on the print port and on the screen.
local report<const> = function(row, text, palette)
	print(text)
	show_line(row, text, palette)
end

local cart_not_bootable<const> = function(reason)
	report(verdict_row, 'CARTRIDGE NOT BOOTABLE', terminal.palette_error)
	if reason ~= nil then
		report(detail_row, reason, terminal.palette_error)
	end
	return 0
end

-- The cartridge's title, and the pad buttons it uses lit up between the others.
local show_manifest<const> = function()
	local manifest<const>: *word = cart_rom + cart_rom[cart_manifest_offset_index]
	report(title_row, string.from_bytes(manifest + cart_manifest_title_offset,
		cart_rom[cart_manifest_length_index] - cart_manifest_title_offset), terminal.palette_accent)
	test_controls.show_buttons(buttons_row, panel_text_column, manifest[cart_manifest_buttons_index], 0xffff)
end

-- Reset inserted the cart and checked its image: report the verdict once.
-- Returns the cart's startup function, or 0 when nothing boots.
local scan_cartridge<const> = function()
	if (*cart_status & 1) == 0 then
		report(verdict_row, 'NO CARTRIDGE', terminal.palette_accent)
		return 0
	end
	local fault<const> = *cart_fault
	if fault ~= 0 then
		return cart_not_bootable(string.format('%s FAULT AT %08XH', cart_fault_names[fault], *cart_fault_address))
	end
	if *cart_rom_byte_count < cart_rom_boot_header_size
		or cart_rom[cart_rom_magic_index] ~= cart_rom_magic
		or cart_rom[cart_rom_header_size_index] < cart_rom_boot_header_size
		or cart_rom[cart_blua32_image_index] == 0
		or cart_rom[cart_blua32_startup_index] == 0 then
		return cart_not_bootable()
	end
	show_manifest()
	report(verdict_row, 'CARTRIDGE READY', terminal.palette_text)
	return cart_rom[cart_blua32_startup_index]
end

local open_boot_screen<const> = function()
	terminal.open(terminal_layout.width, terminal_layout.height)
	clear_panel()
	report(system_row, 'BMSX SYSTEM ROM', terminal.palette_text)
	*boot_startup = scan_cartridge()
	show_line(hint_row, 'SELECT/TAB: TEST SCREEN', terminal.palette_ghost)
	*boot_frame = 0
	*boot_testing = 0
	test_controls.open()
	terminal.flush()
	if *boot_startup == 0 then
		test_picture.draw(test_picture.rectangles)
	else
		test_tone.play()
	end
end

local start_cartridge<const> = function()
	test_picture.clear()
	test_tone.close()
	*irq_mask = 0
	cop0.exec = *boot_startup
end

local update_countdown<const> = function()
	local frame<const> = *boot_frame
	if frame == boot_delay_frames then
		start_cartridge()
		return
	end
	if frame % boot_frames_per_picture == 0 then
		test_picture.draw(frame // boot_frames_per_picture + 1)
	end
	if frame % boot_countdown_frames_per_tenth == 0 then
		local remaining_tenths<const> = (boot_delay_frames - frame) // boot_countdown_frames_per_tenth
		show_line(countdown_row, string.format('BOOTING IN %d.%dS', remaining_tenths // 10, remaining_tenths % 10), terminal.palette_accent)
	end
	*boot_frame = frame + 1
end

local update_boot_screen<const> = function()
	local pressed<const> = test_controls.pressed()
	if *boot_testing ~= 0 then
		if test_screen.update(pressed) then
			start_cartridge()
			return
		end
	elseif (pressed & test_controls.next) ~= 0 then
		*boot_testing = 1
		clear_panel()
		test_screen.open(*boot_startup)
	elseif *boot_startup ~= 0 then
		update_countdown()
	end
	terminal.flush()
end

local init<const> = function()
	*irq_mask = irq_dma_done
	gx_gpu.reset_320x240()
	gx_gpu.display_origin(terminal_layout.vram_origin)
	gx_gpu.draw_target(terminal_layout.vram_origin)
	dma_transfer.copy_to_gp0(assets.bin_gx_system_texture, assets.bin_gx_system_texture_len >> 2)
	open_boot_screen()
end

init()
*irq_mask = irq_dma_done | irq_vblank
while true do
	vblank.wait()
	update_boot_screen()
end

module<entry>
-- BMSX system boot firmware

require('base')
table = require('table')
string = require('string')
utf8 = require('utf8')
coroutine = require('coroutine')
lua_compiler = require('compiler/api')
load = lua_compiler.load
os = require('os')

math = require('math')

local dma_transfer<const> = require('kernel/dma')
local gx_gpu<const> = require('gpu/gpu')
local assets<const> = require('bmsx/system_assets')
local interrupts<const> = require('kernel/interrupts')
local monitor<const> = require('shell/monitor')
require('shell/repl')
local terminal<const> = require('tty/terminal')
local console<const> = require('tty/console')
local terminal_layout<const> = require('tty/layout')
local vblank<const> = require('kernel/vblank')

local irq_mask<const>: *word = 0x08000008
local input_control<const>: *word = 0x08000064

local cart_rom_magic<const> = 0x58534d42
local cart_rom_boot_header_size<const> = 60
local cart_rom_magic_index<const> = 0
local cart_rom_header_size_index<const> = 1
local cart_blua32_image_index<const> = 8
local cart_blua32_startup_index<const> = 10
local cart_status<const>: *word = 0x08010420
local cart_fault<const>: *word = 0x08010424
local cart_fault_address<const>: *word = 0x08010428
local cart_rom_byte_count<const>: *word = 0x08010444
local cart_rom<const>: *word = 0x10000000
local irq_vblank<const> = 0x0004
local irq_dma_done<const> = 0x0001
local input_arm<const> = 0x00000001
local boot_delay_frames<const> = 50
local boot_countdown_frames_per_tenth<const> = 5
local ascii_zero<const> = 0x30

-- The checks of reset's cart validation, by IO_CART_FAULT code.
local cart_fault_names<const> = {
	'IMAGE HEADER', 'STRING DIRECTORY', 'RAM STRING REFERENCE', 'GLOBAL NAME',
	'FUNCTION DIRECTORY', 'CONSTANT', 'TEMPLATE',
}

bss boot_startup: word
bss boot_frame: word

function irq(flags)
	interrupts.dispatch(flags)
end

function exception(error_value)
	monitor.enter(error_value)
end

local cart_not_bootable<const> = function(reason)
	print('CARTRIDGE NOT BOOTABLE')
	if reason ~= nil then
		print(reason)
	end
	terminal.show_status('CARTRIDGE NOT BOOTABLE', terminal.palette_error)
	return 0
end

-- Reset inserted the cart and checked its image: report the verdict once.
-- Returns the cart's startup function, or 0 when nothing boots.
local scan_cartridge<const> = function()
	if (*cart_status & 1) == 0 then
		print('NO CARTRIDGE')
		terminal.show_status('NO CARTRIDGE', terminal.palette_accent)
		return 0
	end
	local fault<const> = *cart_fault
	if fault ~= 0 then
		return cart_not_bootable(string.format('%s FAULT AT %08X', cart_fault_names[fault], *cart_fault_address))
	end
	if *cart_rom_byte_count < cart_rom_boot_header_size
		or cart_rom[cart_rom_magic_index] ~= cart_rom_magic
		or cart_rom[cart_rom_header_size_index] < cart_rom_boot_header_size
		or cart_rom[cart_blua32_image_index] == 0
		or cart_rom[cart_blua32_startup_index] == 0 then
		return cart_not_bootable()
	end
	print('CARTRIDGE READY')
	terminal.show_status('BOOTING IN 1.0S', terminal.palette_accent)
	return cart_rom[cart_blua32_startup_index]
end

local initialize_boot_output<const> = function()
	terminal.open(terminal_layout.width, terminal_layout.height)
	print('BMSX SYSTEM ROM')
	print('CPU       BLUA32')
	print('VIDEO     320X240 50HZ')
	*boot_startup = scan_cartridge()
	*boot_frame = 0
	console.flush()
end

local update_boot_screen<const> = function()
	local startup<const> = *boot_startup
	if startup ~= 0 then
		if *boot_frame >= boot_delay_frames then
			terminal.clear_status()
			terminal.flush()
			*irq_mask = 0
			cop0.exec = startup
			return
		end
		if (*boot_frame % boot_countdown_frames_per_tenth) == 0 then
			local remaining_tenths<const> = (boot_delay_frames - *boot_frame) // boot_countdown_frames_per_tenth
			terminal.put_status(11, ascii_zero + remaining_tenths // 10, terminal.palette_accent)
			terminal.put_status(13, ascii_zero + remaining_tenths % 10, terminal.palette_accent)
		end
		*boot_frame = *boot_frame + 1
	end
	terminal.flush()
end

local init<const> = function()
	*irq_mask = irq_dma_done
	gx_gpu.reset_320x240()
	gx_gpu.display_origin(terminal_layout.vram_origin)
	gx_gpu.draw_target(terminal_layout.vram_origin)
	dma_transfer.copy_to_gp0(assets.bin_gx_system_texture_addr, assets.bin_gx_system_texture_len >> 2)
	initialize_boot_output()
	terminal.flush()
end

init()
*irq_mask = irq_dma_done | irq_vblank
*input_control = input_arm
while true do
	vblank.wait()
	update_boot_screen()
	*input_control = input_arm
end

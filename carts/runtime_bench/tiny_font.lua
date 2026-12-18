-- The 4x6 tiny font, U+0020..U+007E.
local rom<const> = require('cart_assets')
local font<const> = require('cartlib/font')

rodata ascii: word[] = {
	rom.image_tiny_font_0x20, rom.image_tiny_font_0x21, rom.image_tiny_font_0x22, rom.image_tiny_font_0x23, -- 32
	rom.image_tiny_font_0x24, rom.image_tiny_font_0x25, rom.image_tiny_font_0x26, rom.image_tiny_font_0x27, -- 36
	rom.image_tiny_font_0x28, rom.image_tiny_font_0x29, rom.image_tiny_font_0x2a, rom.image_tiny_font_0x2b, -- 40
	rom.image_tiny_font_0x2c, rom.image_tiny_font_0x2d, rom.image_tiny_font_0x2e, rom.image_tiny_font_0x2f, -- 44
	rom.image_tiny_font_0x30, rom.image_tiny_font_0x31, rom.image_tiny_font_0x32, rom.image_tiny_font_0x33, -- 48
	rom.image_tiny_font_0x34, rom.image_tiny_font_0x35, rom.image_tiny_font_0x36, rom.image_tiny_font_0x37, -- 52
	rom.image_tiny_font_0x38, rom.image_tiny_font_0x39, rom.image_tiny_font_0x3a, rom.image_tiny_font_0x3b, -- 56
	rom.image_tiny_font_0x3c, rom.image_tiny_font_0x3d, rom.image_tiny_font_0x3e, rom.image_tiny_font_0x3f, -- 60
	rom.image_tiny_font_0x40, rom.image_tiny_font_0x41, rom.image_tiny_font_0x42, rom.image_tiny_font_0x43, -- 64
	rom.image_tiny_font_0x44, rom.image_tiny_font_0x45, rom.image_tiny_font_0x46, rom.image_tiny_font_0x47, -- 68
	rom.image_tiny_font_0x48, rom.image_tiny_font_0x49, rom.image_tiny_font_0x4a, rom.image_tiny_font_0x4b, -- 72
	rom.image_tiny_font_0x4c, rom.image_tiny_font_0x4d, rom.image_tiny_font_0x4e, rom.image_tiny_font_0x4f, -- 76
	rom.image_tiny_font_0x50, rom.image_tiny_font_0x51, rom.image_tiny_font_0x52, rom.image_tiny_font_0x53, -- 80
	rom.image_tiny_font_0x54, rom.image_tiny_font_0x55, rom.image_tiny_font_0x56, rom.image_tiny_font_0x57, -- 84
	rom.image_tiny_font_0x58, rom.image_tiny_font_0x59, rom.image_tiny_font_0x5a, rom.image_tiny_font_0x5b, -- 88
	rom.image_tiny_font_0x5c, rom.image_tiny_font_0x5d, rom.image_tiny_font_0x5e, rom.image_tiny_font_0x5f, -- 92
	rom.image_tiny_font_0x60, rom.image_tiny_font_0x61, rom.image_tiny_font_0x62, rom.image_tiny_font_0x63, -- 96
	rom.image_tiny_font_0x64, rom.image_tiny_font_0x65, rom.image_tiny_font_0x66, rom.image_tiny_font_0x67, -- 100
	rom.image_tiny_font_0x68, rom.image_tiny_font_0x69, rom.image_tiny_font_0x6a, rom.image_tiny_font_0x6b, -- 104
	rom.image_tiny_font_0x6c, rom.image_tiny_font_0x6d, rom.image_tiny_font_0x6e, rom.image_tiny_font_0x6f, -- 108
	rom.image_tiny_font_0x70, rom.image_tiny_font_0x71, rom.image_tiny_font_0x72, rom.image_tiny_font_0x73, -- 112
	rom.image_tiny_font_0x74, rom.image_tiny_font_0x75, rom.image_tiny_font_0x76, rom.image_tiny_font_0x77, -- 116
	rom.image_tiny_font_0x78, rom.image_tiny_font_0x79, rom.image_tiny_font_0x7a, rom.image_tiny_font_0x7b, -- 120
	rom.image_tiny_font_0x7c, rom.image_tiny_font_0x7d, rom.image_tiny_font_0x7e, -- 124
}

font.define('tiny', { ascii = ascii, line_height = 6 })

return font.get('tiny')

module<entry>
local gx_gpu<const> = require('cartlib/gx/gpu')
local gx_display<const> = require('cartlib/gx/display')
gx_display.reset_320x240()
local vblank<const> = require('cartlib/gx/vblank')

local pads<const>: *word = 0x0800009c
local pad_words<const> = 7
local framebuffer_size<const> = 320 | (240 << 16)
local background<const> = 0xff07111f
local button_up<const> = 0x1000
local button_down<const> = 0x2000
local button_left<const> = 0x4000
local button_right<const> = 0x8000

local frame = 0
local digest = 0x2545f491
local first_x, first_y = 80, 120
local second_x, second_y = 224, 120
local first_before, second_before = 0, 0

-- Two consoles stay in step only when each pad change lands on the same frame on
-- both. The digest folds in the frame number of every change, and nothing on the
-- screen moves while the pads rest, so equal pictures mean equal histories.
local fold<const> = function(value)
	digest = digest ~ value
	digest = digest ~ (digest << 13)
	digest = digest ~ (digest >> 17)
	digest = digest ~ (digest << 5)
end

local step<const> = function(position, buttons, back, ahead, limit)
	if (buttons & back) ~= 0 and position > 8 then position = position - 2 end
	if (buttons & ahead) ~= 0 and position < limit then position = position + 2 end
	return position
end

local draw<const> = function()
	gx_gpu.clear_color(0, framebuffer_size, background)
	for bit = 0, 31 do
		local x<const> = 32 + bit * 8
		local color<const> = ((digest >> bit) & 1) ~= 0 and 0xffffffff or 0xff303848
		gx_gpu.fill_rect_color(x, 16, x + 6, 28, color)
	end
	gx_gpu.fill_rect_color(first_x - 8, first_y - 8, first_x + 8, first_y + 8, 0xffe04040)
	gx_gpu.fill_rect_color(second_x - 8, second_y - 8, second_x + 8, second_y + 8, 0xff4080e0)
end

vblank.wait()

while true do
	vblank.wait()
	local first<const> = pads[0]
	local second<const> = pads[pad_words]
	if first ~= first_before or second ~= second_before then
		fold(frame)
		fold(first)
		fold(second << 1)
		first_before, second_before = first, second
	end
	first_x = step(first_x, first, button_left, button_right, 312)
	first_y = step(first_y, first, button_up, button_down, 232)
	second_x = step(second_x, second, button_left, button_right, 312)
	second_y = step(second_y, second, button_up, button_down, 232)
	draw()
	frame = frame + 1
end

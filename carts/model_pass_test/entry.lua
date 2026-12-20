module<entry>
-- Dedicated static-model/GX integration fixture, not a gameplay cartridge.
local display<const> = require('cartlib/gx/display')
local irq<const> = require('cartlib/irq')
local source<const> = require('cartlib/irq/source')
local world<const> = require('cartlib/world/world')
local scenes<const> = require('cartlib/world/scene_library')
require('scene')

display.reset_320x240()
world.configure({framebuffer_count=2,gameplay_interval_vblanks=1,frame_interval_vblanks=1,
	spaces={'main'},ticks={}})
scenes.instantiate('model_pass.fixture')
local vblank = false
irq.register(source.vblank, function() vblank = true end)
world.start()

while true do
	world.update()
	vblank = false
	repeat await interrupt until vblank
	world.render()
end

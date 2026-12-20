module<entry>
local gx_display<const> = require('cartlib/gx/display')
local irq<const> = require('cartlib/irq')
local source<const> = require('cartlib/irq/source')
gx_display.reset_320x240()
local world<const> = require('cartlib/world/world')
local world_module<const> = require('world_module')
world.configure(world_module)

cartlib_test_ready = false
local vblank = false
irq.register(source.vblank, function() vblank = true end)
world.clear()
world.start()
vblank = false
repeat await interrupt until vblank
cartlib_test_ready = true

while true do
	world.update()
	vblank = false
	repeat await interrupt until vblank
	world.render()
end

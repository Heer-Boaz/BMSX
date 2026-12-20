module<entry>
local gx_display<const> = require('cartlib/gx/display')
local vblank<const> = require('cartlib/gx/vblank')
gx_display.reset_320x240()
local world<const> = require('cartlib/world/world')
local world_module<const> = require('world_module')
world.configure(world_module)

cartlib_test_ready = false
world.clear()
world.start()
vblank.wait()
cartlib_test_ready = true

while true do
	world.update()
	vblank.wait()
	world.render()
end

module<entry>
local rom<const> = require('bmsx/assets')
local gx_display<const> = require('cartlib/gx/display')
local vblank<const> = require('cartlib/gx/vblank')
gx_display.reset_320x240()
local input<const> = require('cartlib/input/input')
input.add_player(1)
input.push_context(1, '2025', { confirm = { 'KeyX' } }, { confirm = { 'a' } })
local world<const> = require('cartlib/world/world')
world.configure(require('world_module'))
local atlas<const> = require('cartlib/gx/atlas')
local game<const> = require('game')

game.register()
atlas.load(rom.texture_font)
game.new()
world.start()
-- Pietsona intentionally advances one gameplay tick across two display frames.
while true do
	vblank.wait()

	world.update()
	vblank.wait()
	world.render()
end

-- Unit fixtures run without the cartridge entry. Admit the same
-- definitions and spaces; the fixture supplies the switch samples.
local world_module<const> = require('world_module')
local world<const> = require('cartlib/world/world')
local display<const> = require('cartlib/gx/display')
local session<const> = require('game/session')

display.reset_320x240_arcade()
world.configure(world_module)
session.register()
world.start()

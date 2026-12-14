local rom<const> = require('bmsx/assets')
local prefab<const> = require('cartlib/world/prefab')
local sprite_component<const> = require('cartlib/component/sprite_component')
local sprite_object<const> = require('cartlib/sprite')

local hangar_ship<const> = {
	definition_id = 'nemesis_s.hangar_ship',
}

local ship<const> = {}
setmetatable(ship, { __index = sprite_object })

function ship:ctor()
	self.burst = self:get_component(sprite_component, 'burst')
	self.burst.visible = false
end

function hangar_ship.register()
	prefab.define({
		def_id = hangar_ship.definition_id,
		class = ship,
		defaults = {
			imgid = rom.image_title_startup_metalion_addr,
			order = 3,
		},
		components = {
			-- The ship body is behind the hangar lip; its exhaust is in front.
			sprite_component.factory({
				id_local = 'burst', imgid = rom.image_title_startup_metalion_addr, order = 5,
			}),
		},
	})
end

return hangar_ship

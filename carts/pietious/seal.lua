local rom<const> = require('bmsx/assets')
local prefab<const> = require('cartlib/world/prefab')
local sprite_object<const> = require('cartlib/sprite')
local input_actioneffect_component<const> = require('cartlib/input/actioneffect/actioneffect_component')
local seal<const> = {}
seal.__index = seal
setmetatable(seal, { __index = sprite_object })

local new_input<const> = input_actioneffect_component.factory({
	program = {
		bindings = {
			{
				name = 'incantation',
				on = { combo = { keyboard = function(owner) return owner.command end } },
				go = { combo = { ['emit.event'] = { event = 'seal.incantation_completed' } } },
			},
		},
	},
})

local register_seal_definition<const> = function()
	prefab.define({
		def_id = 'seal',
		class = seal,
		components = { new_input },
		defaults = {
			order = 23,
			imgid = rom.image_seal_addr,
		},
	})
end

return {
	seal = seal,
	register_seal_definition = register_seal_definition,
}

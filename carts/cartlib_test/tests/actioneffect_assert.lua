local effects<const> = require('cartlib/actioneffects')
local actioneffect_component<const> = require('cartlib/actioneffects/actioneffect_component')
local world<const> = require('cartlib/world/world')

return { kind = 'unit', tests = {
	asking_whether_an_effect_can_be_used_does_not_use_it = function()
		require('cartlib/gx/display').reset_320x240()
		world.configure({ framebuffer_count = 1, gameplay_interval_vblanks = 1,
			frame_interval_vblanks = 1, ticks = {}, spaces = { 'stage' } })
		effects.register_effect('strike', {
			blocked_tags = { 'tired' }, cooldown_ms = 100,
			can_trigger = function(owner, reach) return owner.distance <= reach end,
			handler = function(owner) owner.strikes = owner.strikes + 1 end,
		})
		local tags<const> = {}
		local monk<const> = { distance = 50, strikes = 0, has_tag = function(_, tag) return tags[tag] end }
		local component<const> = actioneffect_component.new(monk)
		component:grant_effect('strike')
		tags.tired = true
		assert(not component:can_trigger('strike', 60))
		tags.tired = nil
		assert(not component:can_trigger('strike', 40))
		assert(component:can_trigger('strike', 60) and component:can_trigger('strike', 60))
		assert(monk.strikes == 0)
		assert(component:trigger('strike', 60) and monk.strikes == 1)
		assert(not component:can_trigger('strike', 60) and not component:trigger('strike', 60))
		assert(monk.strikes == 1)
		world.clear()
	end,
} }

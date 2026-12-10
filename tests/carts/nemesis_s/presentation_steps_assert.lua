local registry<const> = require('cartlib/registry')
local world<const> = require('cartlib/world/world')

return {
	kind = 'integration',
	tests = {
		title_lights_and_signed_lift = function(t)
			t:wait_until('director admission', function() return registry:get('nemesis_s.director') ~= nil end, 120)
			t:at_boundary(world.request_mutation_boundary(), 30)
			local director<const> = registry:get('nemesis_s.director')
			director.state_machines:transition_to('/title')
			local title<const> = registry:get('nemesis_s.title_screen')
			title.state_machines:transition_to('/idle')
			local members<const> = title.presentation.members
			local idle<const> = 'nemesis_s.title_screen.idle'
			local entry<const> = title.timelines:seek(idle, 8)
			assert(entry.last_frame == 23 and members.selector.visible == true
				and members.background.sprite_component.imgid == members.background.images[2])
			title.timelines:seek(idle, 11)
			title.timelines:advance_to(idle, 12)
			assert(members.selector.visible == false
				and members.background.sprite_component.imgid == members.background.images[1])
			title.timelines:advance_to(idle, 11)
			assert(members.selector.visible == true
				and members.background.sprite_component.imgid == members.background.images[2])
			title.state_machines:transition_to('/startup/flight/lift')
			local hangar<const> = title.presentation.members
			local lights<const> = 'nemesis_s.title_screen.hangar'
			local lift<const> = 'nemesis_s.title_screen.lift'
			title.timelines:seek(lights, 20)
			assert(hangar.background.sprite_component.imgid == hangar.background.images[2])
			title.timelines:advance_to(lights, 21)
			assert(hangar.background.sprite_component.imgid == hangar.background.images[1])
			title.timelines:seek(lift, 13)
			assert(hangar.ship.sprite_component.presentation_oy == -16 and hangar.ship.burst.presentation_oy == -16)
			title.timelines:advance_to(lift, 12)
			assert(hangar.ship.sprite_component.presentation_oy == -8 and hangar.ship.burst.presentation_oy == -8)
		end,
	},
}

local motion<const> = require('game/celebration_motion')
local kit<const> = require('content/footballer_poses')
local reactions<const> = require('content/card_reactions')
local cues<const> = require('audio/field_cues')
local sound<const> = require('game/sound')
local rng<const> = require('game/random').advance
local clock<const> = require('cartlib/timeline/clock_source')

local pace<const> = 28

-- 245f4: the field slot that finishes a leg also starts the next one.
-- The two sides leave via mirrored marks along the same touchline.
local leg<const> = function(x, y, destination)
	return {
		entering_state = function(player)
			motion.travel(player, player.side == 0 and x or -x, y, pace)
			motion.advance(player, player.scene.members.match)
		end,
		update = function(player)
			if not motion.advance(player, player.scene.members.match) then return destination end
		end,
	}
end

local run<const> = function(player)
	player.x = player.x + (player.side == 0 and pace or -pace)
	motion.turn(player, player.target)
	motion.stride(player, pace, kit.run, 80)
end

-- 246D6 advances the drawing alone, leaving the camera target at the exit.
local beyond<const> = function(player)
	player.air_x = player.air_x + (player.side == 0 and pace or -pace)
	motion.stride(player, pace, kit.run, 80)
end

-- 246f2: the trip carries the running velocity through the airborne
-- drawings. Once grounded, -1, 0 and +1 neither move nor decay.
local stumble<const> = function(player, cel)
	player.graphic = kit.knockdown + 8 * cel.pose + (((player.facing + 16) & 255) >> 5)
	local route<const> = player.route
	local step<const> = route.vx >>> 16
	if cel.grounded then
		if step >= -1 and step <= 1 then return end
		route.vx = route.vx - (route.vx >>> 3)
	end
	player.x = player.x + step
end

return {
	initial = 'touchline',
	entering_state = function(player)
		player.scene_step, player.scene_frac = 0, 0
	end,
	states = {
		touchline = leg(-0xb00, 0x1900, '/card/exit/border'),
		border = leg(-0xb00, 0x1a80, '/card/exit/bend'),
		bend = leg(-0xa00, 0x1b60, '/card/exit/midfield'),
		midfield = {
			entering_state = function(player)
				player.target = player.side == 0 and 0 or 128
				player.assignment.exit_wait = reactions.walk_hold
				run(player)
			end,
			update = function(player)
				-- The crossing turn has already been drawn. Only now consume
				-- the random choice, once, in field-slot order.
				if (player.x < 0) == (player.side == 0) then
					run(player)
				elseif rng(player.scene.members.match) & 0x8000 == 0 then
					return '/card/exit/trip'
				else
					return '/card/exit/tunnel'
				end
			end,
		},
		trip = {
			entering_state = function(player)
				sound.play(cues.body_hit)
				player.assignment.exit_wait = reactions.stumble_hold
				player.route.vx = (player.side == 0 and pace or -pace) << 16
				player.layer2, player.layer3 = 0, 0
			end,
			timelines = { reaction = {
				def = { phase = 'physical', clock_source = clock.manual, frames = reactions.trip, apply = stumble },
				on_finished = '/card/exit/tunnel',
			} },
			update = function(player) player.timelines:advance('reaction') end,
		},
		beyond = {
			entering_state = function(player)
				player.assignment.exited = true
				player.air_x = player.x
				beyond(player)
			end,
			update = beyond,
			exiting_state = function(player) player.air_x = nil end,
		},
		tunnel = {
			entering_state = run,
			update = function(player)
				if (player.side == 0 and player.x >= 0xd00) or (player.side == 1 and player.x < -0xd00) then
					return '/card/exit/beyond'
				end
				run(player)
			end,
		},
	},
}

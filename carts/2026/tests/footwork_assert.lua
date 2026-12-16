require('tests/football_world')
local aem<const> = require('cartlib/aem')
local assets<const> = require('bmsx/assets')
local captains<const> = require('content/portraits').captains
local field<const> = require('tests/field_entry').players
local cup<const> = require('game/cup')
local aerial<const> = require('actors/footballer/aerial')
local challenges<const> = require('actors/footballer/challenges')

-- Compare every visible pose, height, position and ball release against
-- the pre-migration cart (093864a34), not a new arcade capture.
local first_touch<const> = function(heading, incoming, tick, duration, release, expected)
	local match<const> = field(cup.new(19, 0, 0), 6, 1, 3, 0)
	local player<const>, ball<const> = match.players[1], match.ball
	match.owner, player.has_ball = player, true
	player.target, player.facing = heading, incoming
	ball.flags, ball.z = 0x8000, 0x800123
	aerial.begin(match, player, tick, incoming, true)
	local digest, contact = 0x811c9dc5, -1
	for turn = 0, 150 do
		if turn > 0 and not player:resume_action() then
			assert(turn == duration and contact == release and digest == expected, 'first touch '..turn..'/'..contact..'/'..digest)
			return
		end
		player:publish_pose()
		if not player.has_ball and contact < 0 then contact = turn end
		digest = ((digest ~ player.x) * 16777619 ~ player.y) * 16777619
		digest = ((digest ~ player.graphic) * 16777619 ~ player.draw_z) * 16777619
		digest = ((digest ~ ball.x) * 16777619 ~ ball.y) * 16777619
		digest = ((digest ~ ball.z) * 16777619 ~ ball.flags) * 16777619
		digest = ((digest ~ ball.heading) * 16777619 ~ ball.vz) * 16777619
	end
	error('first touch did not finish')
end

-- World 2.2O: at A2F0 vary D5 and the clock. CF10 samples parity
-- at windup for the first two volleys, at contact for the others.
local goal_mouth<const> = function(tick, incoming, contact, speed, heading, cpu)
	local match<const> = field(cup.new(19, 0, 0), 6, 1, 3, 0)
	local player<const>, ball<const> = match.players[cpu and 2 or 1], match.ball
	match.owner, player.has_ball = player, true
	player.x, player.y = -0x1400, 0x600
	player.target, player.facing = 128, 144
	ball.flags = 0x8000
	match.field_clock = tick - match.tick
	aerial.redirect(match, player, tick, incoming)
	for turn = 1, contact do
		assert(player.has_ball)
		match.field_clock = match.field_clock + 1
		player:resume_action()
	end
	assert(not player.has_ball and ball.speed == speed and ball.heading == heading,
		'first touch: '..ball.speed..' at '..ball.heading)
	return player
end

local sprites<const> = require('video/pitch_sprites')
local kit<const> = require('content/footballer_poses')
local count_shadow<const> = function(picture,graphic)
	if graphic==kit.ground_shadow then picture.count=picture.count+1 end
end

local advance<const> = require('game/match').advance

-- Physical USA/France switches from the World 2.2O captures. No
-- placement or calls to the individual moves.
local run_up<const> = function(direction, last)
	local match<const> = field(cup.new(19, 0, 0), 6, 1, 3, 0)
	match.rng = 0x908e
	for tick = 0x94e, last do advance(match, tick < 2606 and 0 or direction) end
	return match
end

-- Start a slide outside contact range so the carrier can complete
-- the response. The stronger USA fixture beats France's tackle rating.
local evade_slide<const> = function(direction, lift)
	local match<const> = run_up(4, 2663)
	local carrier<const>, defender<const> = match.owner, match.players[20]
	local start<const> = carrier.x
	if lift then match.teams[0].evasion = 12 end
	defender.mark = carrier
	defender.state_machines:dispatch('slide')
	for tick = 2664, 2675 do advance(match, direction) end
	local pad<const> = match.cup.pads[0]
	assert(captains[pad.portrait] == (lift and assets.image_captain_0_skill_1_addr or assets.image_captain_0_idle_addr))
	assert(carrier.has_ball and carrier.draw_z > 256)
	assert((carrier.x > start) == (direction ~= 0))
	if lift then assert(match.ball.z >> 16 == 259)
	else assert(match.ball.z >> 16 == 0) end
	for tick = 2676, 2691 do advance(match, direction) end
	assert(carrier.has_ball and carrier.draw_z == 0 and match.ball.z >> 16 == 0)
	advance(match, direction) -- HUD samples the captain before his field turn.
	assert(captains[pad.portrait] == assets.image_captain_0_idle_addr)
end

-- A8A8: the boot reaches the ball two turns after the pass button.
-- Releasing the stick on that turn still selects the shorter pass.
local chip<const> = function(neutral_tick)
	local match<const> = run_up(8, 2655)
	local ball<const>, passer<const> = match.ball, match.owner
	advance(match, 2 | 32)
	advance(match, neutral_tick > 2657 and 2 or 0)
	assert(passer.has_ball)
	advance(match, neutral_tick > 2658 and 2 or 0)
	assert(not passer.has_ball and ball.heading == 192)
	if neutral_tick <= 2658 then
		assert(ball.speed == 32 and ball.vz == 1597440)
	else
		assert(ball.speed == 20 and ball.vz == 3301376)
	end
	for tick = 2659, 2676 do
		advance(match, tick < neutral_tick and 2 or 0)
		if tick == 2664 then
			assert(captains[match.cup.pads[0].portrait] == assets.image_captain_0_skill_0_addr)
		elseif tick == 2675 then
			assert(aem.current('sfx', assets.audio_cue_25))
			assert(aem.current('sfx', assets.audio_cue_07))
			assert(passer.y == (neutral_tick > tick and 0xd1c or 0xd38))
		end
	end
	assert(captains[match.cup.pads[0].portrait] == assets.image_captain_0_idle_addr)
	assert(ball.kicks == 1 and ball.z >> 16 == (neutral_tick <= 2658 and 185 or 679))
end

-- World 2.2O, USA vs France: reverse the pass relative to the run
-- before the pivot, keeping the stick held through heel contact.
local pivot_backheel<const> = function(direction)
	local match<const> = run_up(4, 2663)
	local carrier<const>, ball<const> = match.owner, match.ball
	advance(match, direction)
	advance(match, direction)
	for tick = 2666, 2677 do
		advance(match, tick < 2671 and (8 | 32) or 8)
		assert(carrier.has_ball, 'backheel released early at '..tick)
	end
	advance(match, 8)
	assert(not carrier.has_ball and ball.speed == 35 and ball.heading == 128, 'backheel at 2678')
	match.scene:dispose()
end

return { kind = 'unit', phase_cycles = {
	quarter_turn_pass = 90000000, half_turn_pass = 90000000,
	jump_slide = 90000000, running_lift = 90000000, standing_lift = 90000000,
	keep_ups = 90000000, third_touch = 90000000, opening_volley = 90000000,
	human_backheel = 90000000, chip_over_marker = 90000000,
}, tests = {
	exhausted_captain = function()
		local match<const> = run_up(4, 2663)
		local pad<const> = match.cup.pads[0]
		pad.captain:spend_stamina(pad.captain.stamina)
		advance(match, 4)
		assert(captains[pad.portrait] == assets.image_captain_0_exhausted_0_addr)
		for tick = 1, 8 do advance(match, 4) end
		assert(captains[pad.portrait] == assets.image_captain_0_exhausted_1_addr)
	end,
	jump_slide = function() evade_slide(4, false) end,
	running_lift = function() evade_slide(4, true) end,
	standing_lift = function() evade_slide(0, true) end,
	opening_volley = function()
		local match<const> = run_up(4 | 32, 2627)
		local ball<const> = match.ball
		for tick = 2628, 2635 do advance(match, 4) end
		assert(captains[match.cup.pads[0].portrait] == assets.image_captain_0_idle_addr)
		assert(match.owner.has_ball and ball.kicks == 0)
		advance(match, 4)
		assert(not match.owner.has_ball and ball.speed == 63 and ball.heading == 0 and ball.z > 0)
	end,
	human_backheel = function()
		local match<const> = run_up(4, 2665)
		local ball<const> = match.ball
		for tick = 2666, 2677 do advance(match, tick < 2670 and (8 | 32) or 0) end
		assert(captains[match.cup.pads[0].portrait] == assets.image_captain_0_skill_1_addr)
		assert(match.owner.has_ball and ball.kicks == 0)
		advance(match, 0)
		assert(not match.owner.has_ball and ball.speed == 32 and ball.heading == 128)
	end,
	quarter_turn_pass = function() pivot_backheel(2) end,
	half_turn_pass = function() pivot_backheel(8) end,
	chip_over_marker = function() chip(2680) end,
	chip_release_early = function() chip(2657) end,
	chip_release_at_contact = function() chip(2658) end,
	chip_release_late = function() chip(2659) end,
	keep_ups = function()
		local match<const> = run_up(8, 2621)
		local ball<const> = match.ball
		for tick = 2622, 2749 do
			advance(match, 16)
			if tick == 2640 then
				assert(match.owner.has_ball and match.owner.side == 0 and ball.z >> 16 == 257)
			elseif tick == 2670 then
				assert(match.owner.has_ball and match.owner.side == 0 and ball.z >> 16 == 386)
			elseif tick == 2700 then
				-- France has taken the ball. Holding X through the handoff
				-- must not trigger a new tackle by the next USA player.
				assert(match.owner.has_ball and match.owner.side == 1 and ball.speed > 0)
			end
		end
		assert(match.owner.has_ball and match.owner.side == 0 and ball.z >> 16 > 256)
	end,
	third_touch = function()
		local match<const> = run_up(4, 2665)
		local ball<const> = match.ball
		for tick = 2666, 2723 do advance(match, 16) end
		-- The third touch reverses the draw-back while retaining possession.
		local before<const> = ball.x
		assert(ball.vz < 0 and ball.vx < 0)
		advance(match, 16)
		assert(match.owner.has_ball and match.owner.side == 0 and ball.x > before and ball.vz > 0)
	end,
	heel_pivot = function()
		local match<const> = field(cup.new(19, 0, 0), 6, 1, 3, 0)
		local player<const> = match.players[1]
		player.target, player.command, player.has_ball = 128, 55, true
		challenges.pivot(player, 0, true)
		local start<const> = player.x
		for turn = 0, 9 do
			if turn > 0 then assert(player:resume_action()) end
			player:publish_pose()
			assert(player.graphic == 0x235 + (turn // 2) * 8)
		end
		assert(not player:resume_action() and player.x == start - 9 * player.dribble)
	end,
	pivot_cancel = function()
		local match<const> = field(cup.new(19, 0, 0), 6, 1, 3, 0)
		local player<const> = match.players[1]
		player.target, player.command = 0, 59
		challenges.pivot(player, 64, false)
		assert(player:resume_action())
		local x<const> = player.x
		player.command = 55
		assert(not player:resume_action() and player.x == x and player.turn_graphic == 0)
	end,
	shadow_cancel = function()
		local match<const> = field(cup.new(19, 0, 0), 6, 1, 3, 0)
		local player<const> = match.players[1]
		player.mark, player.mark_dist = match.players[12], 100
		player.mark.has_ball, player.mark.facing = true, 128
		player.mark.x, player.mark.y = player.x - 100, player.y
		player.facing, player.target, player.command = 32, 0, 59
		challenges.shadow(player, player.x, player.y)
		for turn = 1, 5 do assert(player:resume_action()) end
		assert(player.turn_graphic == 0x66c)
		local x<const> = player.x
		player.command = 55
		assert(not player:resume_action() and player.x == x - player.walk and player.turn_graphic == 0)
	end,
	volley_aim = function() goal_mouth(2624, 160, 8, 54, 110) end,
	cpu_volley = function() goal_mouth(2624, 160, 8, 54, 128, true) end,
	long_volley_aim = function() goal_mouth(2625, 160, 12, 54, 109) end,
	header_aim = function()
		local player<const> = goal_mouth(2624, 128, 15, 63, 109)
		-- World AD82 → CE32: the contact picture already looks down the shot line.
		player:publish_pose()
		assert(player.graphic==0x542,'header facing changed after contact')
		local picture<const> = {count=0}
		for turn=15,24 do
			sprites.compose(player.scene.members.match,picture,count_shadow)
			player:resume_action()
		end
		assert(picture.count==5,'last header pose should have no ground shadow')
		assert(player.x == -0x1671 and player.y == 0x600)
		assert(aem.current('sfx', assets.audio_cue_25))
	end,
	turn_aim = function() goal_mouth(2624, 192, 10, 63, 110) end,
	heel_aim = function() goal_mouth(2624, 0, 12, 63, 110) end,
	falling_aim = function() goal_mouth(2625, 128, 5, 63, 110) end,
	twist_aim = function()
		local player<const> = goal_mouth(2625, 192, 18, 63, 109)
		for turn=19,36 do player:resume_action() end
		local picture<const> = {count=0}
		sprites.compose(player.scene.members.match,picture,count_shadow)
		assert(picture.count==1,'missing shadow at the bottom of the twist')
		player:resume_action()
		sprites.compose(player.scene.members.match,picture,count_shadow)
		assert(picture.count==1,'twist shadow survived landing')
	end,
	scissors_aim = function() goal_mouth(2650, 0, 23, 63, 109) end,
	overhead = function()
		local player<const> = goal_mouth(2730, 0, 17, 63, 109)
		for turn = 18, 24 do player:resume_action() end
		assert(player.x == -0x1550 and player.y == 0x600)
		assert(aem.current('sfx', assets.audio_cue_25))
		for turn = 25, 108 do assert(player:resume_action()) end
		assert(not player:resume_action())
	end,
	short_volley = function() first_touch(0, 32, 0, 32, 8, -780146847) end,
	long_volley = function() first_touch(0, 32, 1, 41, 12, 1042905985) end,
	header = function() first_touch(0, 0, 0, 25, 15, 1349431753) end,
	falling = function() first_touch(0, 0, 1, 89, 5, -1042892741) end,
	heel = function() first_touch(96, 224, 0, 110, 12, -594532798) end,
	scissors_east = function() first_touch(32, 160, 90, 42, 23, 1401517114) end,
	scissors_west = function() first_touch(128, 0, 90, 42, 23, -363312682) end,
	turning = function() first_touch(0, 96, 0, 100, 10, 1638685926) end,
	twisting = function() first_touch(0, 96, 1, 105, 18, 2081326353) end,
} }

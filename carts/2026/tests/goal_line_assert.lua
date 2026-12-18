require('tests/football_world')
local aem<const> = require('cartlib/aem')
local apu<const>: *word = 0x08000120
local assets<const> = require('cart_assets')
local flags<const> = require('rules/ball_flags')
local field<const> = require('tests/field_entry').players
local cup<const> = require('game/cup')
local line<const> = require('game/goal_line')
local camera<const> = require('video/camera')

-- Reference: 290ce234c. Pan out while reactions are still running, then
-- bring the same row back on the opposite side under a different lens.
local run<const> = function(throws, expected)
	local match<const> = field(cup.new(0x13,0,0),6,1,3,0)
	local group<const>, ball<const> = match.goal_line, match.ball
	local signature, contacts = 0, 0
	match.rng = 0x4321
	for tick = 0, 2399 do
		local turn<const> = tick % 600
		local sign<const> = (tick // 600) % 2 == 0 and 1 or -1
		match.scroll_x = turn >= 590 and 0 or sign * 410
		match.scroll_y = tick < 1200 and 320 or 62
		if tick == 1200 then
			match.tracking.focal = 216
			camera.latch(match.tracking)
		end
		local target<const> = group[1 + (tick < 1200 and 0 or 8) + (turn // 74) % 8]
		ball.x, ball.y = (sign * target.x) << 16, target.y << 16
		ball.flags = throws and turn % 74 == 0 and flags.past_goal_line or 0
		ball.z, ball.speed, ball.heading = 0, 79, 194
		line.advance(match)
		if ball.flags & flags.reflected ~= 0 then contacts = contacts + 1 end
		signature = ((signature * 31 + ball.flags) * 31 + ball.speed) * 31 + ball.heading
		for i=1,group.count do
			local slot<const> = group.order[i]
			local actor<const> = group[slot]
			signature = (signature * 31 + slot) * 31 + actor.pose
			if actor.double then signature = signature * 31 + actor.offset end
		end
		signature = signature * 31 + match.rng
	end
	assert(signature == expected, 'line '..signature..' contacts '..contacts)
end

return {kind='unit',phase_cycles={interrupt=120000000,observe=220000000,contacts=220000000},tests={
	-- 22BCC / 22CB0: both attendants sound on impact, not on
	-- approach or while holding the resulting pose.
	impact_sound = function()
		local match<const> = field(cup.new(0x13,0,0),6,1,3,0)
		match.scroll_x, match.scroll_y = 410, 352
		local ball<const> = match.ball
		aem.stop('sfx')
		for i=2,1,-1 do
			local member<const> = match.goal_line[i]
			ball.x, ball.y = member.x << 16, member.y << 16
			ball.flags, ball.speed, ball.heading = flags.past_goal_line, 79, 0x1c2
			ball.z = 200 << 16
			line.advance(match)
			assert(not aem.current('sfx',assets.audio_cue_24))
			ball.z = 199 << 16
			line.advance(match)
			local sound<const> = aem.current('sfx',assets.audio_cue_24)
			assert(sound,'missing impact at '..i)
			while apu[56]-sound.origin<3 do end
			assert(apu[13] & sound.mask~=0,'silent impact at '..i)
			assert(ball.speed==70 and ball.heading==0x142)
			aem.stop('sfx')
			line.advance(match)
			assert(not aem.current('sfx',assets.audio_cue_24) and ball.speed==70)
		end
		match.scene:dispose()
	end,
	interrupt = function()
		local match<const> = field(cup.new(0x13,0,0),6,1,3,0)
		local member<const>, ball<const> = match.goal_line[1], match.ball
		local body<const> = member.timelines:get('body')
		match.scroll_x, match.scroll_y = 410, 352
		for tick=1,900 do
			line.advance(match)
			if body.playing then break end
		end
		assert(body.playing and not member.double)
		ball.x, ball.y, ball.z = member.x << 16, member.y << 16, 200 << 16
		ball.flags, ball.speed, ball.heading = flags.past_goal_line, 79, 194
		line.advance(match)
		assert(ball.speed == 79 and not member.double)
		ball.z = 199 << 16
		line.advance(match)
		assert(ball.speed == 70 and ball.heading == 66 and member.double)
		line.advance(match)
		assert(ball.speed == 70 and body.playing)
		match.scroll_x = 0
		line.advance(match)
		assert(match.goal_line.count == 0 and not body.playing and not member.double)
		match.scroll_x = -410
		ball.x = -ball.x
		line.advance(match)
		assert(ball.speed == 62 and ball.heading == 194 and member.double and not member.mirror)
	end,
	observe = function() run(false,2050592890) end,
	contacts = function() run(true,-2039832541) end,
}}

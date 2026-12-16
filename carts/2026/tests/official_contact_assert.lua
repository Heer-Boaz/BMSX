require('tests/football_world')
local field<const> = require('tests/field_entry').players
local cup<const> = require('game/cup')
local deliver<const> = require('game/kick').pass_to
local clock<const> = require('cartlib/clock')

local hit<const> = function(captain,facing,slow)
	local match<const> = field(cup.new(0x13,0,0),6,1,3,0)
	while match.tick+match.field_clock<0xa66 do match:advance(match.tick+match.field_clock>=0xa65 and 8 or 0) end
	local ball<const>,official<const> = match.ball,match.referee
	local impacts=0
	official:on({event='official_hit',handler=function() impacts=impacts+1 end})
	local player<const> = match.owner
	player.captain=captain
	ball.x,ball.y,ball.z=official.x,official.y,0
	deliver(match,player,slow and -0x1000 or 0x1000,0x1000,slow and 28 or 40)
	match:advance(0)
	official.facing=facing
	local start<const> = official.x//65536
	match:advance(0)
	local expected_hits<const> = slow and 0 or 1
	assert(impacts==expected_hits and not player.has_ball and match:has_tag('live_play'))
	-- World A67..BA0: after the spin the first displacement is the
	-- recovery step, not a second shove from the ball.
	for i=1,400 do
		official.state_machines:update_clock(clock.gameplay)
		if slow then
			-- 2117C: a direct stumble still carries momentum until A84.
			if i==29 then assert(official.x//65536==start-295) end
			if i==161 then assert(official.x//65536==start-415) end
		elseif not captain then
			if i<313 then assert(official.x//65536==start,'official drifted at '..i) end
			if i==313 then assert(official.x//65536==start+(facing==0 and 120 or -120),'wrong recovery step') end
		end
	end
	assert(not official.busy and impacts==expected_hits)
	match.scene:dispose()
end
return {kind='unit',tests={
	captain_strikes_official=function() hit(true,0) end,
	field_player_strikes_official=function() hit(false,0) end,
	slow_ball_stumble=function() hit(false,0,true) end,
	reverse_spin=function() hit(false,128) end,
}}

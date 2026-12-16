require('tests/football_world')
local field<const> = require('tests/field_entry').players
local cup<const> = require('game/cup')
local deliver<const> = require('game/kick').pass_to
local clock<const> = require('cartlib/clock')

local hit<const> = function(captain)
	local match<const> = field(cup.new(0x13,0,0),6,1,3,0)
	while match.tick+match.field_clock<0xa66 do match:advance(match.tick+match.field_clock>=0xa65 and 8 or 0) end
	local ball<const>,official<const> = match.ball,match.referee
	local impacts=0
	official:on({event='official_hit',handler=function() impacts=impacts+1 end})
	local player<const> = match.owner
	player.captain=captain
	ball.x,ball.y,ball.z=official.x,official.y,0
	deliver(match,player,0x1000,0x1000,40)
	match:advance(0)
	match:advance(0)
	assert(impacts==1 and not player.has_ball and match:has_tag('live_play'))
	for i=1,400 do official.state_machines:update_clock(clock.gameplay) end
	assert(not official.busy and impacts==1)
	match.scene:dispose()
end
return {kind='unit',tests={
	captain_strikes_official=function() hit(true) end,
	field_player_strikes_official=function() hit(false) end,
}}

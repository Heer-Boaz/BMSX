require('tests/football_world')
local field<const> = require('tests/field_entry').players
local kick<const> = require('game/kick')
local cup<const> = require('game/cup')
local possession<const> = require('services/possession')

local setup<const> = function(round)
	local match<const> = field(cup.new(0x13,0,0),6,round,3,0)
	match.flow:transition_to('/open_play')
	local keeper<const> = match.players[22]
	keeper.x,keeper.y=-6109,3353
	keeper.fx,keeper.fy=keeper.x<<16,keeper.y<<16
	return match,keeper,match.players[1],match.ball
end

-- World 2660: the ball and the delivery point are on opposite flanks.
local anticipate<const> = function(round)
	local match<const>,keeper<const>,carrier<const>,ball<const> = setup(round)
	ball.x,ball.y,ball.z=-0x1000<<16,0x1300<<16,0x120<<16
	possession.claim(match,carrier)
	kick.pass_to(match,carrier,-0x1800,0xa00,36)
	keeper:update()
	local y<const> = keeper.y
	match.scene:dispose()
	return y
end

local challenge<const> = function()
	local match<const>,keeper<const>,carrier<const>,ball<const> = setup(1)
	carrier.x,carrier.y=keeper.x+151,keeper.y+100
	ball.x,ball.y=carrier.x<<16,carrier.y<<16
	possession.claim(match,carrier)
	keeper:update()
	assert(not carrier.has_ball,'keeper should dislodge the ball immediately')
	return match,keeper,carrier,ball
end

-- Two otherwise identical flights. On the second stride a banana shot
-- turns from 159 to 161. Both World keepers turn from 88 to 80.
local second_stride<const> = function(heading)
	local match<const>,keeper<const>,carrier<const>,ball<const> = setup(1)
	ball.x,ball.y,ball.z=-5100<<16,0x1300<<16,40<<16
	possession.claim(match,carrier)
	kick.launch(match,carrier,159,54,40<<16)
	keeper:update()
	ball:advance(1)
	ball.heading=heading
	keeper:update()
	local facing<const> = keeper.facing
	match.scene:dispose()
	return facing
end

-- World 3781, France: the penalty restart rewrites the integer
-- coordinates at 13558. A second run zeroed D3's fraction at 116B4.
local penalty_return<const> = function(fraction,expected_y)
	local match<const>,keeper<const>,_,ball<const> = setup(1)
	keeper.fy=(keeper.y<<16)|fraction
	ball.flags,ball.speed=0,0
	keeper:receive_restart(match)
	assert(keeper.has_ball and keeper.x==-0x1800 and keeper.y==expected_y,
		'keeper should step into the catch before turning to distribute')
	match.scene:dispose()
end

return {kind='unit',tests={
	penalty_return=function()
		penalty_return(0xa970,0xe30)
		penalty_return(0,0xe2f)
	end,
	curve_during_save=function()
		assert(second_stride(159)==80 and second_stride(161)==80,'the keeper must still turn toward the approaching ball')
	end,
	anticipate_delivery=function()
		assert(anticipate(2)>3353 and anticipate(3)<3353)
	end,
	drive_carrier_back=function()
		local match<const>,keeper<const>,carrier<const> = challenge()
		local x<const> = carrier.x
		for i=2,12 do keeper:update() end
		possession.claim(match,carrier)
		keeper:update()
		carrier:update(match,13)
		assert(not carrier.has_ball and carrier.draw_z>0)
		for i=14,32 do carrier:update(match,i) end
		assert(carrier.x>x and carrier.draw_z==0 and match:has_tag('live_play'),'carrier must land away from goal without a whistle')
		match.scene:dispose()
	end,
	collect_before_impact=function()
		local match<const>,keeper<const>,carrier<const>,ball<const> = challenge()
		ball.x,ball.y,ball.z=keeper.fx,keeper.fy,0
		possession.resolve_contacts(match)
		for i=2,14 do keeper:update() end
		carrier:update(match,14)
		assert(keeper.has_ball and match:has_tag('keeper_service') and carrier.draw_z==0)
		match.scene:dispose()
	end,
}}

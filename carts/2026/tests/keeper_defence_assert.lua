require('tests/football_world')
local field<const> = require('tests/field_entry').players
local kick<const> = require('game/kick')
local cup<const> = require('game/cup')
local possession<const> = require('services/possession')
local rank<const> = require('game/relations').rank
local dismiss<const> = require('services/roster').remove
local hit<const> = require('actors/footballer/hit_reactions').hit
local contact<const> = require('rules/contact')
local camera<const> = require('video/camera')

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

-- A loose ball on the USA side. The last defender is far away;
-- the next one can still get to the ball unless the keeper rushes out.
local loose_ball<const> = function(x,distance,missing)
	local m<const> = field(cup.new(0x13,0,0),6,1,3,0)
	m.flow:transition_to('/open_play')
	local keeper<const>,last<const> = m.players[11],m.players[10]
	keeper.x,keeper.y=6000,0xe80
	keeper.fx,keeper.fy=keeper.x<<16,keeper.y<<16
	for i=6,10 do m.players[i].x,m.players[i].y=x-1600,keeper.y end
	m.players[9].x=x-distance
	if missing=='dismissed' then dismiss(m,last)
	elseif missing=='down' then hit(last,m.players[12],contact.knockdown) end
	m.ball.x,m.ball.y,m.ball.z,m.ball.speed,m.ball.flags=x<<16,keeper.fy,0,0,1
	rank(m,m.ranks,x,keeper.y,true)
	keeper:update()
	local x<const> = keeper.x
	m.scene:dispose()
	return x
end

local challenge<const> = function(after_knockdown)
	local match<const>,keeper<const>,carrier<const>,ball<const> = setup(1)
	if after_knockdown then
		hit(carrier,match.players[12],contact.knockdown)
		for turn=1,120 do carrier:resume_action() end
		assert(not carrier:resume_action(),'carrier must be back on the field')
	end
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
	require('game/set_piece_actor').restart_in_hand(match,keeper.side)
	assert(keeper.has_ball and keeper.x==-0x1800 and keeper.y==expected_y,
		'keeper should step into the catch before turning to distribute')
	match.scene:dispose()
end

-- 11390: the whistle can precede the delivery. Keep the same stretch
-- across that interval, then interrupt it on the actual pass.
local restart_gesture<const> = function(delivery)
	local match<const>,keeper<const>,carrier<const>,ball<const> = setup(3)
	-- 11384 only offers a gesture to a keeper in the camera shot.
	camera.cut(match,keeper.x >>> 4,(keeper.y >>> 4)-16)
	camera.publish_actor(match,keeper)
	match.rng=0x803
	match.flow:transition_to('/ball_out')
	for turn=1,30 do keeper:update() end
	ball.x,ball.y,ball.z=-0x1000<<16,0x1300<<16,0x120<<16
	possession.claim(match,carrier)
	if delivery=='early' then kick.pass_to(match,carrier,-0x1800,0xa00,36) end
	keeper:update()
	match.flow:transition_to('/open_play')
	if delivery=='early' then
		keeper:update()
		assert(keeper.y<3353,'a pass already in flight prevents the stretch')
		match.scene:dispose()
		return
	end
	for turn=1,9 do keeper:update() end
	assert(keeper.x==-6109 and keeper.y==3353,'whistle alone must not end the stretch')
	if delivery then
		kick.pass_to(match,carrier,-0x1800,0xa00,36)
		keeper:update()
		assert(keeper.x==-6109 and keeper.y==3353,'settle before pursuing the pass')
		keeper:update()
		assert(keeper.y<3353,'cover the landing point on the next turn')
	else
		for turn=10,37 do keeper:update() end
		assert(keeper.x==-6109 and keeper.y==3353,'complete the gesture before moving')
		keeper:update()
		assert(keeper.x~=-6109 or keeper.y~=3353,'return to defence after the final stance')
	end
	match.scene:dispose()
end

return {kind='unit',tests={
	pass_before_stretch=function() restart_gesture('early') end,
	stretch_until_pass=function() restart_gesture('late') end,
	stretch_without_pass=function() restart_gesture() end,
	loose_ball_cover=function()
		assert(loose_ball(4900,1024)==6008,'leave the ball to the covering defender')
		assert(loose_ball(4900,1025)==5954,'rush out beyond the cover radius')
	end,
	loose_ball_missing_defender=function()
		assert(loose_ball(4900,1600,'dismissed')==6008,'keeper rushed out after a dismissal')
		assert(loose_ball(4900,1600,'down')==6008,'keeper rushed out with a defender down')
		assert(loose_ball(5232,1600,'dismissed')==6010,'keeper left the line at three body lengths')
		assert(loose_ball(5233,1600,'dismissed')==5954,'keeper did not contest a close ball')
	end,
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
		for attempt=1,2 do
			local match<const>,keeper<const>,carrier<const> = challenge(attempt==2)
			local x<const> = carrier.x
			for i=2,12 do keeper:update() end
			possession.claim(match,carrier)
			keeper:update()
			carrier:update(match,13)
			assert(not carrier.has_ball and carrier.draw_z>0)
			for i=14,32 do carrier:update(match,i) end
			assert(carrier.x>x and carrier.draw_z==0 and match:has_tag('live_play'),'carrier must land away from goal without a whistle')
			match.scene:dispose()
		end
	end,
	-- World A66-A67: the keeper continues the loose-ball run even
	-- when an attacker gets a pass away between two keeper turns.
	pass_during_rush=function()
		local match<const>,keeper<const>,carrier<const>,ball<const> = setup(1)
		carrier.x,carrier.y=keeper.x+512,keeper.y+100
		ball.x,ball.y,ball.z,ball.flags=carrier.x<<16,carrier.y<<16,0,0
		keeper:update()
		local x<const> = keeper.x
		possession.claim(match,carrier)
		kick.pass_to(match,carrier,carrier.x,carrier.y+0x800,32)
		ball.z=0x100<<16
		keeper:update()
		assert(keeper.x>x,'keeper abandoned the rush for the pass line')
		local forward<const> = keeper.x
		ball.x=-0x1000<<16
		keeper:update()
		assert(keeper.x<forward,'keeper missed the pass after leaving the pursuit zone')
		match.scene:dispose()
	end,
	claim_during_rush=function()
		local match<const>,keeper<const>,carrier<const>,ball<const> = setup(1)
		carrier.x,carrier.y=keeper.x+151,keeper.y+100
		ball.x,ball.y,ball.z,ball.flags=carrier.x<<16,carrier.y<<16,0,0
		keeper:update()
		assert(keeper.x> -6109 and keeper.y>3353,'keeper must rush the loose ball')
		possession.claim(match,carrier)
		keeper:update()
		assert(not carrier.has_ball,'keeper should tackle on the first turn after the claim')
		match.scene:dispose()
	end,
	receiving_at_impact=function()
		local match<const>,keeper<const>,carrier<const>,ball<const> = challenge()
		for i=2,12 do keeper:update() end
		ball.x,ball.y,ball.z,ball.flags,ball.speed=carrier.x<<16,carrier.y<<16,0,0,30
		possession.resolve_contacts(match)
		assert(carrier.has_ball)
		keeper:update()
		carrier:update(match,13)
		assert(carrier.has_ball and carrier.draw_z==0,'keeper must not knock a pending receiver off the ball')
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

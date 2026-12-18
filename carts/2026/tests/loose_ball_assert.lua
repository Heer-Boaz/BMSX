require('tests/football_world')
local field<const> = require('tests/field_entry').players
local cup<const> = require('game/cup')
local possession<const> = require('services/possession')
local rank<const> = require('game/relations').rank
local aerial<const> = require('actors/footballer/aerial')
local kick<const> = require('game/kick')
local controls<const> = require('game/controls')

-- A deflection runs east after the programmed flight ends. The closest
-- teammate is behind it. The next is also behind, the third ahead of it.
local loose<const> = function()
	local m<const> = field(cup.new(19,0,0),6,1,3,0)
	m.flow:transition_to('/open_play')
	for i=12,21 do
		local player<const> = m.players[i]
		player.x,player.y,player.screen_x=-0x1600,0xe80,0
		player.target,player.facing=0,0
	end
	m.players[12].x,m.players[13].x,m.players[14].x=-400,-600,800
	local ball<const> = m.ball
	ball.x,ball.y,ball.heading,ball.speed=0,0xe80<<16,0,12
	ball.flags,ball.land_ticks=0x2001,0
	rank(m,m.ranks,0,0xe80,true)
	return m
end

-- A second joystick takes over the receiver before the first touch.
local reception<const> = function(speed,buttons)
	local m<const> = loose()
	local pad<const>,runner<const> = m.cup.pads[1],m.players[12]
	controls.attach(m,pad,1)
	controls.assign(pad,m.players[16])
	m.ball.x,m.ball.speed=runner.x<<16,speed
	possession.resolve_contacts(m)
	controls.steer(m,buttons<<pad.shift,true)
	runner:update(m,0)
	return m,runner
end

-- A40/A41: same runner, same shot input, only the incoming speed differs.
local pickup_shot<const> = function(speed)
	local m<const> = loose()
	local pad<const>,runner<const> = m.cup.pads[1],m.players[12]
	controls.attach(m,pad,1)
	controls.steer(m,0,true)
	runner:update(m,0xa40)
	m.ball.x,m.ball.speed=runner.x<<16,speed
	possession.resolve_contacts(m)
	assert(runner.has_ball)
	controls.steer(m,20<<pad.shift,true)
	runner:update(m,0xa41)
	if speed==0 then
		assert(not runner.has_ball and m.ball.speed==63 and m.ball.z==0,'shoot a stationary pickup immediately')
	else
		for tick=0xa42,0xa46 do
			assert(runner.has_ball,'wind up the volley before contact')
			runner:update(m,tick)
		end
		assert(not runner.has_ball and m.ball.speed==63 and m.ball.z >>> 16==0xc0,'volley a moving pickup')
	end
	m.scene:dispose()
end

-- D53E/D606: the nearest runner is already controlled. On the line
-- the search stops; one unit beyond it the next runner can take over.
local sideline<const> = function(coop)
	local m<const> = loose()
	local pad<const> = m.cup.pads[1]
	controls.attach(m,pad,1)
	local current<const>,next_runner<const> = m.players[12],m.players[13]
	if coop then
		local second<const> = m.cup.pads[0]
		controls.detach(m,second)
		controls.attach(m,second,1)
		controls.assign(second,m.players[16])
		second.actor.x,second.actor.y=0,0x100
		possession.claim(m,second.actor)
	end
	current.x,current.y=0x680,0x100
	next_runner.x,next_runner.y=0x681,0x100
	next_runner.screen_x,next_runner.screen_y=0,100
	rank(m,m.ranks,0,0x100,true)
	-- In co-op the first poll skips the human ball carrier.
	local polls<const> = coop and 2 or 1
	for i=1,polls do controls.steer(m,0,true) end
	current.y=0xff
	for i=1,polls do controls.steer(m,0,true) end
	assert(pad.actor==current,'standing on the line keeps the stick')
	controls.steer(m,0,true)
	assert(pad.actor==next_runner,'outside the line the next runner takes over even one unit farther away')
end

-- D590 vs D66E: a solo stick waits for the opponent to finish a
-- shot before handing off to an attacker at or beyond the penalty area.
local deep_switch<const> = function(coop,x)
	local m<const> = loose()
	local pad<const>,kicker<const> = m.cup.pads[0],m.players[12]
	local current<const>,runner<const> = pad.actor,m.players[5]
	if coop then controls.attach(m,m.cup.pads[1],0) end
	current.x,current.y=x+0x800,0xe80
	runner.x,runner.y,runner.screen_x,runner.screen_y=x,0xd80,0,100
	kicker.x,kicker.y=x,0xe80
	m.ball.x=x<<16
	possession.claim(m,kicker)
	kick.shoot(m,kicker,0,true)
	rank(m,m.ranks,x,0xe80,true)
	controls.steer(m,0,true)
	if not coop and x<=-0x1200 then
		assert(pad.actor==current,'do not switch deep during the shot')
		while kicker:resume_action() do controls.steer(m,0,true) end
		assert(pad.actor==current,'stay with the defender throughout the follow-through')
		controls.steer(m,0,true)
	end
	assert(pad.actor==runner,'take control of the advanced runner')
	m.scene:dispose()
end

local keeper_catch<const> = function(polls)
	local m<const> = loose()
	local pad<const>,keeper<const> = m.cup.pads[0],m.players[11]
	local runner<const> = pad.actor
	runner.x,runner.y,runner.screen_x=0,0xe80,0
	keeper.screen_x,keeper.screen_y=128,runner.screen_y
	rank(m,m.ranks,0,0xe80,true)
	for i=1,polls do controls.steer(m,0,true) end
	possession.claim(m,keeper)
	controls.steer(m,0,true)
	assert(pad.actor==keeper,'take control on the catch')
	controls.steer(m,0,true)
	assert(pad.actor==(polls==49 and runner or keeper) and keeper.has_ball,'only a travelling marker permits a handoff during the catch')
	m.scene:dispose()
end

-- 8216: the ball returns to the striker after a bounce. The shot
-- still owns the player, even without a standing kick pose.
local rebound<const> = function(volley)
	local m<const> = loose()
	local player<const>,ball<const> = m.players[1],m.ball
	player.x,player.y,player.target=0x1000,0xe80,0
	possession.claim(m,player)
	if volley then
		aerial.redirect(m,player,1,64)
		while player.has_ball do player:resume_action() end
	else
		kick.shoot(m,player,0,true)
	end
	ball.flags,ball.speed,ball.z=0,30,0
	repeat
		ball.x,ball.y=player.x<<16,player.y<<16
		possession.resolve_contacts(m)
		assert(not player.has_ball,'no second touch during the shot')
	until not player:resume_action()
	ball.x,ball.y=player.x<<16,player.y<<16
	possession.resolve_contacts(m)
	assert(player.has_ball,'can receive the rebound after recovery')
	m.scene:dispose()
end

-- A loose ball reaches the player three turns into his challenge.
local challenge_reception<const> = function(move,held)
	local m<const> = loose()
	local runner<const>,ball<const>,pad<const> = m.players[12],m.ball,m.cup.pads[1]
	controls.attach(m,pad,1)
	controls.assign(pad,runner)
	runner.state_machines:dispatch(move)
	for tick=1,3 do runner:update(m,tick) end
	local start<const> = runner.x
	ball.x,ball.z,ball.speed,ball.flags=(start+48)<<16,36<<16,30,1
	possession.resolve_contacts(m)
	if move=='captain_strike' then
		assert(not runner.has_ball and ball.speed==30,'the ball passes the committed captain')
	else
		assert(runner.has_ball,'take possession during the challenge')
		runner.command=63~4
		if held then runner.command=runner.command~32 end
		runner:update(m,4)
		runner.command=63~4
		local resume<const> = held and 19 or 12
		for tick=5,resume-1 do runner:update(m,tick) end
		assert(runner.x==start and runner.has_ball,'finish the strike or cushion the ball')
		runner:update(m,resume)
		assert(runner.x>start and runner.has_ball,'run immediately after recovery')
	end
	m.scene:dispose()
end

-- C20C and C294 sample different inputs. A teammate challenges just
-- as a pass reaches him; the distant joystick asks for a direct pass.
local teammate_reception<const> = function(holding_button)
	local m<const> = loose()
	local runner<const>,ball<const>,pad<const> = m.players[12],m.ball,m.cup.pads[1]
	controls.attach(m,pad,1)
	controls.assign(pad,m.players[16])
	controls.steer(m,32<<pad.shift,false)
	runner.state_machines:dispatch('standing_strike')
	for tick=1,3 do runner:update(m,tick) end
	ball.x,ball.z,ball.speed,ball.flags=runner.x<<16,36<<16,30,1
	possession.resolve_contacts(m)
	assert(runner.has_ball)
	runner.command=holding_button and 0x10 or 0x30
	runner:update(m,4)
	if holding_button then
		assert(runner.has_ball and ball.kicks==0,'the original button keeps the challenge running')
	else
		assert(not runner.has_ball and ball.kicks==1 and ball.speed==32,'the incoming joystick passes instead of finishing the strike')
	end
	m.scene:dispose()
end

return {kind='unit',tests={
	teammate_pass = function() teammate_reception(false) end,
	teammate_strike = function() teammate_reception(true) end,
	strike_trap = function() challenge_reception('standing_strike',false) end,
	strike_held = function() challenge_reception('standing_strike',true) end,
	trip_trap = function() challenge_reception('trip',false) end,
	captain_strike = function() challenge_reception('captain_strike',false) end,
	-- 1751E / 8212: a formation recall takes effect before the runner moves.
	recall_during_pass = function()
		local m<const> = loose()
		local runner<const> = m.players[12]
		m.ball.x=runner.x<<16
		require('game/formation').recall(m,runner.side)
		possession.resolve_contacts(m)
		assert(not runner.has_ball,'recalled runner intercepted a loose pass')
		m.scene:dispose()
	end,
	slide_interception = function()
		local m<const> = loose()
		local runner<const>,ball<const> = m.players[12],m.ball
		runner.mark=ball
		runner.state_machines:dispatch('slide',true)
		runner:update(m,1)
		local start<const> = runner.x
		ball.x,ball.speed,ball.flags=(start+48)<<16,30,1
		for _,height in ipairs({0,449,448}) do
			ball.z=height<<16
			possession.resolve_contacts(m)
			if height~=448 then assert(not runner.has_ball,'below or above the sliding player') end
		end
		assert(runner.has_ball and ball.speed==34,'intercept the descending ball in mid-slide')
		runner:update(m,2)
		assert(runner.has_ball and runner.x>start and ball.speed==0,'settle it without interrupting the slide')
		m.scene:dispose()
	end,
	running_rebound = function() rebound(false) end,
	twisting_rebound = function() rebound(true) end,
	deep_shot = function() deep_switch(false,-0x1200) end,
	outside_shot = function() deep_switch(false,-0x11ff) end,
	coop_deep_shot = function() deep_switch(true,-0x1200) end,
	keeper_catch_settled = function() keeper_catch(48) end,
	keeper_catch_flying = function() keeper_catch(49) end,
	keeper_delivery = function()
		local m<const> = loose()
		local pad<const>,keeper<const>,runner<const> = m.cup.pads[0],m.players[11],m.players[5]
		controls.assign(pad,keeper)
		possession.claim(m,keeper)
		m.ball:release(m.owner,keeper,128,40,0)
		m.ball.x=-0x1200<<16
		runner.x,runner.y=-0x1200,0xe80
		rank(m,m.ranks,-0x1200,0xe80,true)
		controls.steer(m,0,true)
		assert(pad.actor==keeper,'no handoff to an attacker on the penalty line')
		runner.x=-0x11ff
		rank(m,m.ranks,-0x1200,0xe80,true)
		controls.steer(m,0,true)
		assert(pad.actor==runner,'take control one unit back towards midfield')
		m.scene:dispose()
	end,
	sideline_switch = function() sideline(false) end,
	coop_sideline_switch = function() sideline(true) end,
	contested_reception = function()
		local m<const> = loose()
		local receiver<const>,challenger<const> = m.players[1],m.players[12]
		receiver.x,receiver.y=challenger.x+64,challenger.y
		m.ball.x=challenger.x<<16
		possession.resolve_contacts(m)
		assert(challenger.has_ball and not receiver.has_ball,'challenge before the first dribble')
		receiver:update(m,0)
		m.ball.x,m.ball.y=receiver.x<<16,receiver.y<<16
		possession.resolve_contacts(m)
		assert(challenger.has_ball and not m.set_piece,'fallen receiver cannot win it straight back')
	end,
	cushion_moving_ball = function()
		local m<const>,runner<const> = reception(12,4)
		for tick=1,7 do runner:update(m,tick) end
		assert(runner.has_ball and runner.x==-400,'let the ball settle before running')
		runner:update(m,8)
		assert(runner.x> -400,'resume the held direction after the trap')
	end,
	stationary_pickup = function()
		local _,runner<const> = reception(0,4)
		assert(runner.has_ball and runner.x> -400,'no trap delay on a stationary ball')
	end,
	ground_shot = function() pickup_shot(0) end,
	moving_volley = function() pickup_shot(12) end,
	direct_pass = function()
		local m<const>,runner<const> = reception(12,32)
		assert(not runner.has_ball and m.ball.speed==32 and m.ball.kicks==1)
	end,
	first_touch_header = function()
		local m<const>,runner<const> = reception(12,20)
		for tick=1,15 do
			assert(runner.has_ball and m.ball.kicks==0)
			runner:update(m,tick)
		end
		assert(not runner.has_ball and m.ball.speed==63 and m.ball.kicks==1 and m.ball.z>0)
	end,
	run_on = function()
		local m<const> = loose()
		local first<const>,cover<const> = m.players[12],m.players[14]
		first:update(m,0)
		cover:update(m,0)
		assert(first.x> -400 and cover.x<800,'both teammates must close on the loose ball')
		local x<const> = first.x
		m.ball.x= -1000<<16
		rank(m,m.ranks,-1000,0xe80,true)
		first:update(m,1)
		assert(first.x<x,'the run must follow a reversal')
	end,
	finish_run_before_switch = function()
		local m<const> = loose()
		local pad<const>,runner<const>,current<const> = m.cup.pads[1],m.players[12],m.players[16]
		controls.attach(m,pad,1)
		controls.assign(pad,current)
		runner:update(m,0)
		controls.steer(m,0,true)
		assert(pad.actor==current,'do not take over a teammate during his receiving run')
		m.ball.x=runner.x<<16
		possession.resolve_contacts(m)
		controls.steer(m,0,true)
		assert(pad.actor~=runner and runner.has_ball,'the receiver finishes his first touch before the handoff')
		runner:update(m,1)
		controls.steer(m,0,true)
		assert(pad.actor==runner and runner.has_ball,'control follows the completed reception')
	end,
	coop_first_touch = function()
		local m<const> = loose()
		local near<const>,far<const> = m.cup.pads[0],m.cup.pads[1]
		controls.detach(m,near)
		controls.attach(m,near,1)
		controls.attach(m,far,1)
		local runner<const> = m.players[12]
		controls.assign(far,m.players[16])
		controls.assign(near,m.players[13])
		runner:update(m,0)
		m.ball.x=runner.x<<16
		possession.resolve_contacts(m)
		controls.steer(m,32<<far.shift,true)
		runner:update(m,1)
		assert(not runner.has_ball and m.ball.kicks==1 and m.ball.speed==32,
			'the farther joystick plays a direct pass on first touch')
		controls.steer(m,0,true)
		assert(far.actor==runner and near.actor~=runner,'handoff survives the immediate pass')
	end,
	leave_to_human = function()
		local m<const> = loose()
		controls.attach(m,m.cup.pads[1],1)
		m.ball.speed=0
		local cover<const> = m.players[14]
		cover:update(m,0)
		assert(cover.x>=800,'do not contest a stationary ball within reach of the human player')
	end,
}}

local ball_flags<const> = require('rules/ball_flags')
local possession<const> = require('services/possession')
local state<const> = require('actors/goalkeeper/states')
local kit<const> = require('content/goalkeeper_poses')
local cues<const> = require('audio/field_cues')
local match_phase<const> = require('rules/match_phase')
local stands<const> = require('game/stands')
local sound<const> = require('game/sound')
local geo<const> = require('game/geometry')
local motion<const> = require('actors/goalkeeper/movement')
local rng<const> = require('game/random').advance
local kick<const> = require('game/kick')
local pose<const> = require('actors/goalkeeper/catch_pose')
local show_pair<const> = require('actors/footballer/ball_pose').show
local set<const> = require('game/set_piece_actor')
local layers<const>: *u8 = pose.orders
local directions<const>: *u8 = pose.orders+114

-- 1217e, 123b2, 124de: this task survives the suspension of the regular
-- ball task. A held composite is NOT a second ball following the keeper.

local slide<const> = function(goalkeeper,ball)
	goalkeeper.vx,goalkeeper.vy=geo.vector(ball.heading,ball.speed)
	motion.step(goalkeeper,goalkeeper.vx,goalkeeper.vy)
	if not motion.in_penalty_area(goalkeeper) then ball.speed=0;motion.stay_in_penalty_area(goalkeeper) end
	local decay<const> = ball.speed>>3
	ball.speed=decay~=0 and ball.speed-decay or 0
end

-- 12854 and 128dc: A drops then kicks, B throws. The CPU chooses
-- straight or diagonal with one word. Straight up/down is biased away
-- from the goal by exactly one octant for the human goalie's team.
local choose_delivery<const> = function(match,goalkeeper,by_hand)
	local delivery_heading
	if goalkeeper.control then
		delivery_heading=directions[goalkeeper.command&15]
		if delivery_heading==255 then delivery_heading=goalkeeper.side==0 and 128 or 0
		elseif delivery_heading==64 or delivery_heading==192 then delivery_heading=delivery_heading+((delivery_heading==64)==(goalkeeper.side==0) and 32 or -32) end
	else
		local direction_roll<const> = rng(match)&3
		local bias<const> = direction_roll==0 and 32 or (direction_roll==3 and -32 or 0)
		delivery_heading=goalkeeper.side==0 and (128+bias) or (-bias)&255
	end
	local ball<const> = match.ball
	ball.parked=true;goalkeeper.facing=delivery_heading;goalkeeper.distribution_ticks=0;goalkeeper.gait=goalkeeper.timeout&65535
	if by_hand then goalkeeper.distribution_stage=state.distribution.throw
	else
		goalkeeper.distribution_stage=state.distribution.punt;ball.flags=(ball.flags|0x400)&0xff5f
		goalkeeper.vx,goalkeeper.vy=geo.vector(delivery_heading,goalkeeper.walk)
	end
end

local deliver<const> = function(match,goalkeeper,reach,speed)
	local dx<const>,dy<const> = geo.vector(goalkeeper.facing,reach)
	kick.pass_to(match,goalkeeper,goalkeeper.x+dx//65536,math.max(0x400,math.min(0x1600,goalkeeper.y+dy//65536)),speed)
end

local distribute<const> = function(goalkeeper,match)
	local ball<const> = match.ball
	local delivery_tick=goalkeeper.distribution_ticks
	if goalkeeper.distribution_stage==state.distribution.collect then
		sound.play(cues.keeper_catch) -- 1217e
		-- 12198 tests height at receipt, not the predicted landing.
		ball.parked=true;goalkeeper.distribution_ticks=0;delivery_tick=0;goalkeeper.save_stage=state.save.tracking
		ball.speed=ball.speed//2
		if ((ball.z//65536-goalkeeper.z)&65535)>128 or ball.flags&ball_flags.power_mask~=0 then
			ball.flags=ball.flags&0xfcff
			stands.start(0x3e) -- 121fa
			goalkeeper.distribution_stage=state.distribution.high_catch;goalkeeper.flash=15;goalkeeper.slide_done=false
			goalkeeper.base=kit.high_catch+6*(((goalkeeper.facing+16)&255)>>5)
		else goalkeeper.distribution_stage=state.distribution.low_catch;goalkeeper.base=kit.reaching_catch+15*(((goalkeeper.facing+16)&255)>>5) end
	end
	if goalkeeper.distribution_stage==state.distribution.high_catch then
		if not goalkeeper.slide_done then
			slide(goalkeeper,ball)
			if ball.speed<=8 then goalkeeper.slide_done=true;goalkeeper.distribution_ticks=0 end
		elseif delivery_tick>=31 then
			ball.heading=goalkeeper.facing;goalkeeper.distribution_stage=state.distribution.turn_upfield;delivery_tick=0
		end
		if goalkeeper.distribution_stage==state.distribution.high_catch then
			goalkeeper.graphic=goalkeeper.base;goalkeeper.plain=6
			goalkeeper.layer2=(((goalkeeper.facing-48)&255)<32) and 0 or goalkeeper.base+1
			goalkeeper.distribution_ticks=goalkeeper.distribution_ticks+1
			return true
		end
	elseif goalkeeper.distribution_stage==state.distribution.low_catch then
		if delivery_tick<46 then
			if delivery_tick<12 then slide(goalkeeper,ball) end
			if delivery_tick<4 then goalkeeper.graphic=goalkeeper.base
			else
				local stage<const> = delivery_tick<12 and 1+((delivery_tick-4)>>2) or (delivery_tick<30 and 3 or 4+((delivery_tick-30)>>2))
				show_pair(goalkeeper,goalkeeper.base+stage,goalkeeper.base+stage+7,layers[(((goalkeeper.facing+16)&255)>>5)*7+stage-1])
			end
			goalkeeper.distribution_ticks=delivery_tick+1;return true
		end
		goalkeeper.distribution_stage=state.distribution.turn_upfield;delivery_tick=0
	end
	if goalkeeper.distribution_stage==state.distribution.turn_upfield then
		if delivery_tick==0 then stands.interruption() end -- 123be
		local delivery_heading<const> = goalkeeper.side==0 and 128 or 0
		if delivery_tick<30 then
			local turn_delta<const> = ((delivery_heading-goalkeeper.facing+128)&255)-128
			-- 12422 writes the low byte, 12434 adds to the word:
			-- the French keeper can publish 0100 until 124de clears it.
			if turn_delta>=-7 and turn_delta<=7 then goalkeeper.facing=(goalkeeper.facing&0xff00)|delivery_heading
			else goalkeeper.facing=(goalkeeper.facing+(turn_delta>0 and 8 or -8))&65535 end
			local facing_octant<const> = (goalkeeper.facing>>5)&7
			goalkeeper.graphic=kit.turning_with_ball+facing_octant;goalkeeper.plain=1;goalkeeper.layer2=kit.ready_outer_layer+facing_octant
			goalkeeper.layer3=(facing_octant>=4 and kit.ready_layers or kit.held_ball_layer)+facing_octant
			goalkeeper.layer4=(facing_octant>=4 and kit.held_ball_layer or kit.ready_layers)+facing_octant
			goalkeeper.distribution_ticks=delivery_tick+1;return true
		end
		goalkeeper.facing=delivery_heading;match.tracking.offset_x=goalkeeper.side==0 and -104 or 104
		goalkeeper.timeout=239
		if not goalkeeper.control then goalkeeper.timeout=goalkeeper.timeout-60-(rng(match)&63) end
		if (match.tick+match.field_clock)&1~=0 then goalkeeper.distribution_stage=state.distribution.bounce_ball;ball.heading=delivery_heading
		else goalkeeper.distribution_stage=state.distribution.wait_for_input end
		goalkeeper.idle_frame=0;goalkeeper.idle_left=30;delivery_tick=0
	end

	-- 12642 is called per original wait iteration. On catching the idle
	-- bounce, control reaches the next wait and polls again on that tick.
	while goalkeeper.distribution_stage==state.distribution.bounce_ball or goalkeeper.distribution_stage==state.distribution.wait_for_input do
		local timeout<const> = goalkeeper.timeout-1;goalkeeper.timeout=timeout
		local command<const> = goalkeeper.control and goalkeeper.last_command or 63
		if timeout<0 then choose_delivery(match,goalkeeper,not goalkeeper.control and ((match.tick+match.field_clock)&1)~=0);delivery_tick=0;break
		elseif command&16==0 then choose_delivery(match,goalkeeper,false);delivery_tick=0;break
		elseif command&32==0 then choose_delivery(match,goalkeeper,true);delivery_tick=0;break end
		if goalkeeper.distribution_stage==state.distribution.wait_for_input then
			local base<const> = goalkeeper.side==0 and kit.wait_west or kit.wait_east
			if goalkeeper.idle_left==0 then
				goalkeeper.idle_frame=(goalkeeper.idle_frame&3)+1
				local direction_roll<const> = rng(match)&7
				goalkeeper.idle_left=5+(direction_roll==0 and 14 or direction_roll)
			end
			show_pair(goalkeeper,base+goalkeeper.idle_frame,base+goalkeeper.idle_frame+5,1)
			goalkeeper.idle_left=goalkeeper.idle_left-1;return true
		end
		local base<const> = goalkeeper.side==0 and kit.bounce_west or kit.bounce_east
		if delivery_tick<24 then
			local body_sprite<const> = base+(delivery_tick>>3);show_pair(goalkeeper,body_sprite,body_sprite+4,1)
		elseif delivery_tick==24 then
			-- 1257c positions the integer halves before the ball wakes.
			ball.x=((goalkeeper.x+(goalkeeper.side==0 and -120 or 120))<<16)|(ball.x&65535)
			ball.y=(goalkeeper.y<<16)|(ball.y&65535);ball.z=(256<<16)|(ball.z&65535)
			ball.speed=0;ball.vz=-0x100000;ball.parked=false;goalkeeper.graphic=base+2
		elseif delivery_tick==25 then
			if ball.vz>0 and ball.z//65536>=192 then ball.parked=true;delivery_tick=26;goto poll end
			if ball.z//65536==0 then ball.vz=0x200000 end
			goalkeeper.graphic=base+(ball.z//65536<160 and 3 or 2)
			goalkeeper.distribution_ticks=delivery_tick;return true
		else
			local body_sprite<const> = base+(delivery_tick<30 and 2 or 1);show_pair(goalkeeper,body_sprite,body_sprite+4,1)
			if delivery_tick==33 then delivery_tick=7 end
		end
		goalkeeper.distribution_ticks=delivery_tick+1;return true
		::poll::
	end
	if goalkeeper.distribution_stage==state.distribution.throw then
		local facing_octant<const> = goalkeeper.facing>>5
		local base<const> = kit.throw+facing_octant*8
		if delivery_tick<20 then
			local pose_index<const> = delivery_tick<8 and 0 or (delivery_tick<14 and 1 or 2)
			local order=layers[90+facing_octant*3+pose_index]
			if pose_index~=0 and order==0 then order=1 end
			show_pair(goalkeeper,base+pose_index,base+pose_index+5,order)
		else
			if delivery_tick==20 then
				ball.x=(goalkeeper.x<<16)|(ball.x&65535);ball.y=(goalkeeper.y<<16)|(ball.y&65535)
				ball.z=((goalkeeper.z+384)<<16)|(ball.z&65535);ball.parked=false
				deliver(match,goalkeeper,0xe00,36);ball.flags=(ball.flags|0x400)&0xff5f
			end
			goalkeeper.graphic=base+(delivery_tick<29 and 3 or 4)
		end
		if delivery_tick<38 then goalkeeper.distribution_ticks=delivery_tick+1;return true end
	elseif goalkeeper.distribution_stage==state.distribution.punt then
		local base<const> = kit.punt+(goalkeeper.facing>>5)*9
		if delivery_tick<4 then show_pair(goalkeeper,base,base+8,1)
		elseif delivery_tick<60 then
			if delivery_tick==4 then
				local dx<const>,dy<const> = geo.vector(goalkeeper.facing,128)
				ball.x=((goalkeeper.x+dx//131072)<<16)|(ball.x&65535);ball.y=((goalkeeper.y+dy//131072)<<16)|(ball.y&65535)
				ball.z=(320<<16)|(ball.z&65535);ball.parked=false
				kick.launch(match,goalkeeper,goalkeeper.facing,goalkeeper.walk+6,0)
			elseif delivery_tick==28 then
				ball.flags=ball.flags&0xf7ff
				if ball.heading==goalkeeper.facing then deliver(match,goalkeeper,0x1200,40) end
			end
			motion.step(goalkeeper,goalkeeper.vx,goalkeeper.vy)
			goalkeeper.graphic=base+1+((delivery_tick-4)>>3)
		end
		if delivery_tick<60 then goalkeeper.distribution_ticks=delivery_tick+1;return true end
		goalkeeper.distribution_stage=state.distribution.retreat
	end
	if goalkeeper.distribution_stage==state.distribution.retreat and not motion.in_penalty_area(goalkeeper) then
		local delivery_heading<const> = geo.polar((goalkeeper.side==0 and 0x1700 or -0x1700)-goalkeeper.x,0xd80-goalkeeper.y)
		goalkeeper.facing=geo.turn_toward(goalkeeper.facing,delivery_heading)
		goalkeeper.vx,goalkeeper.vy=geo.vector(delivery_heading,goalkeeper.walk);motion.step(goalkeeper,goalkeeper.vx,goalkeeper.vy);goalkeeper.gait=(goalkeeper.gait+8)&65535;goalkeeper.movement=state.movement.running
		return true
	end
	-- 12a34/17a6c release the match before normal actor dispatch resumes.
	goalkeeper.distribution_stage=state.distribution.none;goalkeeper.seen_kick=ball.kicks;goalkeeper.walking=false;goalkeeper.flight=false
	stands.resume();match.stand_zone=-1;match.tracking.offset_x=0;match.phase=match_phase.open_play
	return false
end

local wait<const> = coroutine.yield

-- 1303c..13248, task 01. Use the keeper's live fractional registers.
-- Moving the ball to the spot is not a new match or a keeper-hand service.
local take_goal_kick<const> = function(goalkeeper,match,restart)
	local camera<const>,ball<const> = match.tracking,match.ball
	local x<const>,y<const> = restart.x<0 and -0x1900 or 0x1900,restart.y>0xe80 and 0x1200 or 0xa00
	possession.claim_for_restart(match,goalkeeper);camera.lock=ball;camera.locked=true
	goalkeeper.waiting_out=false;goalkeeper.break_left=0;goalkeeper.break_frame=0;goalkeeper.break_cell=0
	goalkeeper.save_stage=state.save.tracking;goalkeeper.distribution_stage=state.distribution.none;goalkeeper.plain=0;goalkeeper.layer2,goalkeeper.layer3,goalkeeper.layer4=0,0,0
	set.approach(match,goalkeeper,x,y,x>0 and 128 or 0,goalkeeper.walk*2)
	camera.lock=goalkeeper;camera.offset_x=goalkeeper.side==0 and -120 or 120;camera.offset_y=0
	ball.x=((x+(x<0 and 448 or -448))<<16)|(ball.x&65535);ball.y=(y<<16)|(ball.y&65535)
	ball.z=ball.z&65535;ball.speed,ball.vz=0,0;ball.parked=false
	ball.flags=ball.flags&0xe41b;possession.claim_for_restart(match,goalkeeper)
	goalkeeper.x,goalkeeper.y=goalkeeper.fx//65536,goalkeeper.fy//65536;goalkeeper.movement=state.movement.ready
	local human<const> = match.teams[goalkeeper.side].count>0
	local kick_command=(match.tick+match.field_clock)&3>1 and 62 or 63
	local input_ticks_left=human and 239 or 59
	repeat
		wait()
		if restart.age>=124 then
			if human then kick_command=goalkeeper.command end
			if kick_command&48~=48 then break end
			input_ticks_left=input_ticks_left-1
		end
	until input_ticks_left<0
	local aim_row<const> = (kick_command&3)-1
	if aim_row~=2 then
		while goalkeeper:run_to_mark(goalkeeper.side==0 and 0x1850 or -0x1850,y+(aim_row==0 and 256 or -256),goalkeeper.walk) do wait() end
	end
	local kick_heading<const>,distance<const> = geo.polar(ball.x//65536-goalkeeper.fx//65536,ball.y//65536-goalkeeper.fy//65536)
	local vx<const>,vy<const> = geo.vector(kick_heading,math.max(0,distance-16))
	local dx<const>,dy<const> = (vx//65536)<<12,(vy//65536)<<12
	local run_up_sprite<const> = kit.goal_kick+9*(((kick_heading+16)&255)>>5)
	goalkeeper.movement=state.movement.action_pose;goalkeeper.layer2=0;goalkeeper.layer3=0
	-- 131ae latches the single composite base before the run-up. The
	-- separate facing word at 131c2 is not the graphic selector. In the
	-- F3 task it also depends on D1 left by the preceding sprite-list
	-- insertion; its open comparison is recorded in uitbal.md.
	for run_up_tick=0,27 do
		goalkeeper.facing=geo.turn_toward(goalkeeper.facing,kick_heading);motion.step(goalkeeper,dx,dy)
		goalkeeper.graphic=run_up_sprite+(run_up_tick>>2);wait()
		if run_up_tick==10 then
			local rx<const>,ry<const> = rng(match),rng(match)
			local tx<const> = (0x700+(rx&511))*(goalkeeper.side==0 and 1 or -1)
			local ty<const> = aim_row==2 and y or ((aim_row==0 and 0x600 or 0x1400)+(ry&255)-128)
			kick.pass_to(match,goalkeeper,tx,ty,48);set.whistle(match)
		end
	end
	goalkeeper.set_task=nil;goalkeeper.save_stage=state.save.tracking;goalkeeper.seen_kick=ball.kicks;goalkeeper.walking=false;goalkeeper.flight=false
end
return {advance=distribute,take_goal_kick=take_goal_kick}

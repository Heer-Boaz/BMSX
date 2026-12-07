local cues<const> = require('audio/field_cues')
local match_phase<const> = require('rules/match_phase')
local stands<const> = require('game/stands')
local sound<const> = require('game/sound')
local geo<const> = require('game/geometry')
local motion<const> = require('game/keeper_motion')
local rng<const> = require('game/random').advance
local kick<const> = require('game/kick')
local pose<const> = require('game/keeper_pose')
local layers<const>: *u8 = pose.orders
local directions<const>: *u8 = pose.orders+114

-- 1217e, 123b2, 124de: this task survives the suspension of the regular
-- ball task. A held composite is NOT a second ball following the keeper.
local pickup<const>,high<const>,low<const>,turn<const>,wait<const>,juggle<const>,punt<const>,throw<const>,retreat<const> = 1,2,3,4,5,6,7,8,9

local slide<const> = function(goalkeeper,ball)
	goalkeeper.vx,goalkeeper.vy=geo.vector(ball.heading,ball.speed)
	motion.move(goalkeeper,goalkeeper.vx,goalkeeper.vy)
	if not motion.inside(goalkeeper) then ball.speed=0;motion.clamp(goalkeeper) end
	local decay<const> = ball.speed>>3
	ball.speed=decay~=0 and ball.speed-decay or 0
end

-- 12854 and 128dc: A drops then kicks, B throws. The CPU chooses
-- straight or diagonal with one word. Straight up/down is biased away
-- from the goal by exactly one octant for the human goalie's team.
local issue<const> = function(match,goalkeeper,by_hand)
	local h
	if goalkeeper.control then
		h=directions[goalkeeper.command&15]
		if h==255 then h=goalkeeper.side==0 and 128 or 0
		elseif h==64 or h==192 then h=h+((h==64)==(goalkeeper.side==0) and 32 or -32) end
	else
		local r<const> = rng(match)&3
		local bias<const> = r==0 and 32 or (r==3 and -32 or 0)
		h=goalkeeper.side==0 and (128+bias) or (-bias)&255
	end
	local ball<const> = match.ball
	ball.parked=true;goalkeeper.facing=h;goalkeeper.service_tick=0;goalkeeper.gait=goalkeeper.timeout&65535
	if by_hand then goalkeeper.service=throw
	else
		goalkeeper.service=punt;ball.flags=(ball.flags|0x400)&0xff5f
		goalkeeper.vx,goalkeeper.vy=geo.vector(h,goalkeeper.walk)
	end
end

local deliver<const> = function(match,goalkeeper,reach,speed)
	local dx<const>,dy<const> = geo.vector(goalkeeper.facing,reach)
	kick.pass_to(match,goalkeeper,goalkeeper.x+dx//65536,math.max(0x400,math.min(0x1600,goalkeeper.y+dy//65536)),speed)
end

local advance<const> = function(match,goalkeeper)
	local ball<const> = match.ball
	local n=goalkeeper.service_tick
	if goalkeeper.service==pickup then
		sound.play(cues.keeper_catch) -- 1217e
		-- 12198 tests height at receipt, not the predicted landing.
		ball.parked=true;goalkeeper.service_tick=0;n=0;goalkeeper.mode=0
		ball.speed=ball.speed//2
		if ((ball.z//65536-goalkeeper.z)&65535)>128 or ball.flags&0x300~=0 then
			ball.flags=ball.flags&0xfcff
			stands.start(0x3e) -- 121fa
			goalkeeper.service=high;goalkeeper.flash=15;goalkeeper.slide_done=false
			goalkeeper.base=0xfad+6*(((goalkeeper.facing+16)&255)>>5)
		else goalkeeper.service=low;goalkeeper.base=0x1085+15*(((goalkeeper.facing+16)&255)>>5) end
	end
	if goalkeeper.service==high then
		if not goalkeeper.slide_done then
			slide(goalkeeper,ball)
			if ball.speed<=8 then goalkeeper.slide_done=true;goalkeeper.service_tick=0 end
		elseif n>=31 then
			ball.heading=goalkeeper.facing;goalkeeper.service=turn;n=0
		end
		if goalkeeper.service==high then
			goalkeeper.graphic=goalkeeper.base;goalkeeper.plain=6
			goalkeeper.layer2=(((goalkeeper.facing-48)&255)<32) and 0 or goalkeeper.base+1
			goalkeeper.service_tick=goalkeeper.service_tick+1
			return true
		end
	elseif goalkeeper.service==low then
		if n<46 then
			if n<12 then slide(goalkeeper,ball) end
			if n<4 then goalkeeper.graphic=goalkeeper.base
			else
				local stage<const> = n<12 and 1+((n-4)>>2) or (n<30 and 3 or 4+((n-30)>>2))
				pose.pair(goalkeeper,goalkeeper.base+stage,goalkeeper.base+stage+7,layers[(((goalkeeper.facing+16)&255)>>5)*7+stage-1])
			end
			goalkeeper.service_tick=n+1;return true
		end
		goalkeeper.service=turn;n=0
	end
	if goalkeeper.service==turn then
		if n==0 then stands.interruption() end -- 123be
		local h<const> = goalkeeper.side==0 and 128 or 0
		if n<30 then
			local d<const> = ((h-goalkeeper.facing+128)&255)-128
			-- 12422 writes the low byte, 12434 adds to the word:
			-- the French keeper can publish 0100 until 124de clears it.
			if d>=-7 and d<=7 then goalkeeper.facing=(goalkeeper.facing&0xff00)|h
			else goalkeeper.facing=(goalkeeper.facing+(d>0 and 8 or -8))&65535 end
			local oct<const> = (goalkeeper.facing>>5)&7
			goalkeeper.graphic=0xf05+oct;goalkeeper.plain=1;goalkeeper.layer2=0xe7d+oct
			goalkeeper.layer3=(oct>=4 and 0xe6d or 0xefd)+oct
			goalkeeper.layer4=(oct>=4 and 0xefd or 0xe6d)+oct
			goalkeeper.service_tick=n+1;return true
		end
		goalkeeper.facing=h;match.tracking.offset_x=goalkeeper.side==0 and -104 or 104
		goalkeeper.timeout=239
		if not goalkeeper.control then goalkeeper.timeout=goalkeeper.timeout-60-(rng(match)&63) end
		if (match.tick+match.field_clock)&1~=0 then goalkeeper.service=juggle;ball.heading=h
		else goalkeeper.service=wait end
		goalkeeper.idle_frame=0;goalkeeper.idle_left=30;n=0
	end

	-- 12642 is called per original wait iteration. On catching the idle
	-- bounce, control reaches the next wait and polls again on that tick.
	while goalkeeper.service==juggle or goalkeeper.service==wait do
		local timeout<const> = goalkeeper.timeout-1;goalkeeper.timeout=timeout
		local command<const> = goalkeeper.control and goalkeeper.last_command or 63
		if timeout<0 then issue(match,goalkeeper,not goalkeeper.control and ((match.tick+match.field_clock)&1)~=0);n=0;break
		elseif command&16==0 then issue(match,goalkeeper,false);n=0;break
		elseif command&32==0 then issue(match,goalkeeper,true);n=0;break end
		if goalkeeper.service==wait then
			local base<const> = goalkeeper.side==0 and 0x1127 or 0x111d
			if goalkeeper.idle_left==0 then
				goalkeeper.idle_frame=(goalkeeper.idle_frame&3)+1
				local r<const> = rng(match)&7
				goalkeeper.idle_left=5+(r==0 and 14 or r)
			end
			pose.pair(goalkeeper,base+goalkeeper.idle_frame,base+goalkeeper.idle_frame+5,1)
			goalkeeper.idle_left=goalkeeper.idle_left-1;return true
		end
		local base<const> = goalkeeper.side==0 and 0x1138 or 0x1131
		if n<24 then
			local g<const> = base+(n>>3);pose.pair(goalkeeper,g,g+4,1)
		elseif n==24 then
			-- 1257c positions the integer halves before the ball wakes.
			ball.x=((goalkeeper.x+(goalkeeper.side==0 and -120 or 120))<<16)|(ball.x&65535)
			ball.y=(goalkeeper.y<<16)|(ball.y&65535);ball.z=(256<<16)|(ball.z&65535)
			ball.speed=0;ball.vz=-0x100000;ball.parked=false;goalkeeper.graphic=base+2
		elseif n==25 then
			if ball.vz>0 and ball.z//65536>=192 then ball.parked=true;n=26;goto poll end
			if ball.z//65536==0 then ball.vz=0x200000 end
			goalkeeper.graphic=base+(ball.z//65536<160 and 3 or 2)
			goalkeeper.service_tick=n;return true
		else
			local g<const> = base+(n<30 and 2 or 1);pose.pair(goalkeeper,g,g+4,1)
			if n==33 then n=7 end
		end
		goalkeeper.service_tick=n+1;return true
		::poll::
	end
	if goalkeeper.service==throw then
		local oct<const> = goalkeeper.facing>>5
		local base<const> = 0x113f+oct*8
		if n<20 then
			local i<const> = n<8 and 0 or (n<14 and 1 or 2)
			local order=layers[90+oct*3+i]
			if i~=0 and order==0 then order=1 end
			pose.pair(goalkeeper,base+i,base+i+5,order)
		else
			if n==20 then
				ball.x=(goalkeeper.x<<16)|(ball.x&65535);ball.y=(goalkeeper.y<<16)|(ball.y&65535)
				ball.z=((goalkeeper.z+384)<<16)|(ball.z&65535);ball.parked=false
				deliver(match,goalkeeper,0xe00,36);ball.flags=(ball.flags|0x400)&0xff5f
			end
			goalkeeper.graphic=base+(n<29 and 3 or 4)
		end
		if n<38 then goalkeeper.service_tick=n+1;return true end
	elseif goalkeeper.service==punt then
		local base<const> = 0x1191+(goalkeeper.facing>>5)*9
		if n<4 then pose.pair(goalkeeper,base,base+8,1)
		elseif n<60 then
			if n==4 then
				local dx<const>,dy<const> = geo.vector(goalkeeper.facing,128)
				ball.x=((goalkeeper.x+dx//131072)<<16)|(ball.x&65535);ball.y=((goalkeeper.y+dy//131072)<<16)|(ball.y&65535)
				ball.z=(320<<16)|(ball.z&65535);ball.parked=false
				kick.launch(match,goalkeeper,goalkeeper.facing,goalkeeper.walk+6,0)
			elseif n==28 then
				ball.flags=ball.flags&0xf7ff
				if ball.heading==goalkeeper.facing then deliver(match,goalkeeper,0x1200,40) end
			end
			motion.move(goalkeeper,goalkeeper.vx,goalkeeper.vy)
			goalkeeper.graphic=base+1+((n-4)>>3)
		end
		if n<60 then goalkeeper.service_tick=n+1;return true end
		goalkeeper.service=retreat
	end
	if goalkeeper.service==retreat and not motion.inside(goalkeeper) then
		local h<const> = geo.polar((goalkeeper.side==0 and 0x1700 or -0x1700)-goalkeeper.x,0xd80-goalkeeper.y)
		goalkeeper.facing=geo.turn_toward(goalkeeper.facing,h)
		goalkeeper.vx,goalkeeper.vy=geo.vector(h,goalkeeper.walk);motion.move(goalkeeper,goalkeeper.vx,goalkeeper.vy);goalkeeper.gait=(goalkeeper.gait+8)&65535;goalkeeper.motion=1
		return true
	end
	-- 12a34/17a6c release the match before normal actor dispatch resumes.
	goalkeeper.service=0;goalkeeper.seen_kick=ball.kicks;goalkeeper.walking=false;goalkeeper.flight=false
	stands.resume();match.stand_zone=-1;match.tracking.offset_x=0;match.phase=match_phase.open_play
	return false
end

return {advance=advance,pickup=pickup,turn=turn,high=high}

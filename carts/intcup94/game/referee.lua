local ball_flags<const> = require('rules/ball_flags')
local cues<const> = require('audio/field_cues')
local match_phase<const> = require('rules/match_phase')
local sound<const> = require('game/sound')
local geo<const> = require('game/geometry')
local divs<const> = require('game/words').divs
local next_word<const> = require('game/random').advance
local steps<const>: *word = geo.ref_step
local scripts<const>: *u16 = require('game/poses').program+62

-- Referee task 20bc8/20bee. This US-FRA field entry already has the
-- official facing the centre. The presentation releases him before P1.
local new<const> = function()
	return {x=0,y=0x1000<<16,facing=192,aim=192,busy=true,mode=0,remaining=0,pc=0,pose=0,cycle=0,vx=0}
end

-- 2071a: only a foul-producing contact asks the official. His view
-- is a world-space box and a forward half-plane, not a random roll.
local notice<const> = function(match,challenger,opponent)
	local r<const> = match.ref
	if match.phase~=match_phase.open_play or match.ball.flags&ball_flags.powered~=0 or r.busy or challenger.is_goalkeeper then return end
	if ((challenger.screen_x+176)&65535)>=352 or ((challenger.screen_y+32)&65535)>=480 then return end
	local dx<const>,dy<const> = challenger.x-r.x//65536,challenger.y-r.y//65536
	if ((dx+0x4c0)&65535)>=0x980 or ((dy+0x4c0)&65535)>=0x980 then return end
	-- dbb0 adds the selected member's challenge bonus to +32. +93
	-- belongs to the two SUPER GUARD escorts (302e2), not ordinary AI pursuit.
	if match.teams[challenger.side].ref_exempt then return end
	local h<const> = geo.polar(dx,dy)
	if ((h-r.facing+64)&255)>=128 then return end
	local x<const>,y<const> = (challenger.x+opponent.x)//2,(challenger.y+opponent.y)//2
	local g<const> = {offender=challenger,officiated=match.teams[challenger.side].count>0 and match.cup.pads[challenger.last_port],side=1-challenger.side,x=math.max(-0x1900,math.min(0x1900,x)),
		y=math.max(0x200,math.min(0x1800,y)),heading=(h+16)&0xe0,kind=3,age=0}
	match.phase=match_phase.foul;match.set_piece=g;match.stop_x=g.x;match.stop_y=g.y
	match.ball.flags=match.ball.flags|0x800;match.line_pending=false
	r.busy=true
end

local advance<const> = function(match)
	local r<const> = match.ref
	-- 20a98 / 20ae0: the official runs to the crossing or corner,
	-- turns, then points. His ordinary watch-ball RNG does not run here.
	local g<const> = r.signal
	if g then
		r.busy=true;r.signal=nil
		local left<const> = g.kind==2 and g.x<r.x//65536 or g.kind==1 and g.x<0
		local dx<const> = g.x+(left and 256 or -256)-r.x//65536
		local dy<const> = g.y+(g.kind==1 and (g.y>=0xe80 and 64 or -64) or 0)-r.y//65536
		local h<const>,d<const> = geo.polar(dx,dy)
		r.mode=9;r.aim=(h+16)&0xe0;r.mirror=left;r.cycle=0;r.step=0
		r.remaining=d//36-1
		r.x=r.x&0xffff0000;r.y=r.y&0xffff0000
		if r.remaining>0 then r.vx=divs(dx<<16,r.remaining+1);r.vy=divs(dy<<16,r.remaining+1) end
	end
	if r.mode==9 then
		if r.remaining>0 then
			r.remaining=r.remaining-1;r.x=r.x+r.vx;r.y=r.y+r.vy
			r.step=r.step+42130
			if r.step>=65536 then r.step=r.step-65536;r.cycle=(r.cycle+4)&31 end
			local d<const> = ((r.aim-r.facing+128)&255)-128
			r.facing=(r.facing+math.max(-8,math.min(8,d)))&255
			return
		end
		r.mode=10;r.aim=r.y//65536>=0xe80 and 192 or 64
	end
	if r.mode==10 then
		if match.phase~=match_phase.ball_out then r.remaining=0;r.mode=0
		elseif r.facing~=r.aim then
			local d<const> = ((r.aim-r.facing+128)&255)-128
			r.facing=(r.facing+math.max(-8,math.min(8,d)))&255;return
		else r.mode=11;r.pose=0x12af;r.remaining=16 end
	end
	if r.mode==11 then
		if r.remaining==0 then
			if r.pose==0x12af then r.pose=0x12b0;r.remaining=40
			elseif match.phase==match_phase.ball_out then r.remaining=8 else r.mode=0 end
		end
		if r.mode==11 then r.remaining=r.remaining-1;return end
	end
	if match.tick<118 then return end -- 9c4: opening whistle task is signalled
	if match.tick==118 then r.remaining=79;r.mode=1 end
	if r.mode==1 then
		if r.remaining>0 then r.remaining=r.remaining-1;return end
		r.pc=0;r.remaining=scripts[0];r.pose=scripts[1];r.mode=2
	end
	-- 21588, 215d8 and 21082 share the referee's pair programs (2169a),
	-- not the players' DBRA records. A zero duration ends the program.
	if r.mode>=2 and r.mode<=5 then
		if r.remaining==0 then
			r.pc=r.pc+2;r.remaining=scripts[r.pc]
			if r.remaining==0 then
				if r.mode==4 then r.mode=6
				else r.mode=0;r.pose=0 end
			else r.pose=scripts[r.pc+1]
				if r.mode==5 and r.pose==0x1255 then
					r.x=r.x+((r.facing==0 and 0x90 or -0x90)<<16)
				end
			end
		end
		if r.remaining~=0 then
			if r.mode==2 and r.remaining==20 then sound.play(cues.whistle) end -- 2159a
			r.remaining=r.remaining-1
			if r.mode==4 then r.x=r.x+(r.vx<<16) end
			return
		end
	end
	if r.mode==6 then
		local delta<const> = r.vx//8
		if delta==0 then r.mode=5;r.pc=20;r.pose=scripts[21];r.remaining=scripts[20]-1
		else r.vx=r.vx-delta;r.x=r.x+(r.vx<<16) end
		return
	end
	-- 20c1a..20ce6 samples a direction every seven ticks. A referee
	-- watching the ball is a real consumer of the same word as the teams.
	if r.remaining==0 then
		r.busy=false
		local dx<const>,dy<const> = match.ball.x//65536-r.x//65536,match.ball.y//65536-r.y//65536
		local h<const> = geo.polar(dx,dy)
		r.aim=h&0xf0;r.remaining=7
		local oct<const> = (r.aim+16)&0xe0
		if oct~=((r.facing+16)&0xe0) then r.mode=7
		elseif (oct&127)==64 and next_word(match)<255 then
			r.mode=3;r.facing=r.facing<128 and 64 or 192
			r.pc=7;r.remaining=scripts[7]-1;r.pose=scripts[8];return
		elseif dx>=-1152 and dx<1152 and dy>=-1152 and dy<1152 then
			r.mode=0;r.facing=oct;r.cycle=0
		elseif (oct&127)==0 and next_word(match)<192 then
			r.mode=4;r.pc=12;r.remaining=scripts[12]-1;r.pose=scripts[13]
			r.facing=((r.facing+64)&128);r.vx=r.facing==0 and 13 or -13
			r.x=r.x+(r.vx<<16);return
		else r.mode=8 end
	end
	r.remaining=r.remaining-1
	if r.mode~=0 then
		local d<const> = ((r.aim-r.facing+128)&255)-128
		r.facing=(r.facing+math.max(-4,math.min(4,d)))&255
		if r.mode==8 then
			local oct<const> = r.facing>>4
			r.x=r.x+steps[oct];r.y=r.y+steps[(oct+12)&15];r.cycle=(r.cycle+1)&31
		end
	end
end
return {new=new,advance=advance,notice=notice}

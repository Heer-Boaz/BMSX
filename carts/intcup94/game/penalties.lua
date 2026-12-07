local cues<const> = require('audio/field_cues')
local sound<const> = require('game/sound')
local detach<const> = require('game/controls').detach
local apu<const> = require('cartlib/apu')
local music<const> = require('game/music')
local stands<const> = require('game/stands')
local both_out<const> = 3 -- 2cc34: both side pointers become -1, nobody qualifies
local ball_physics<const> = require('game/ball')
local keeper<const> = require('game/penalty_keeper')
local random<const> = require('game/random')
local commands<const>: *u8 = keeper.commands
local camera<const> = require('video/camera')
-- 2ccb0: table addressed by completed kicks 6..10 and signed score difference.
-- 1 = second side, 2 = first side, FF = open a new pair on an equal score.
rodata decisions: u8[] = {
	1,0,0,0,0,0,2, 1,1,0,0,0,0,2, 1,1,0,0,0,2,2,
	1,1,1,0,0,2,2, 1,1,1,255,2,2,2
}
rodata direction: u8[] = {0xc0,0xb4,0xcc,0xc0}
local verdict<const> = function(n,us,fr)
	if n<6 or (n>10 and n&1~=0) then return 0 end
	return decisions[(math.min(n,10)-6)*7+us-fr+3]
end

local setup<const> = function(match,shootout)
	local ball<const> = match.ball
	ball.x,ball.y,ball.z=0x200<<16,0x1080<<16,0
	ball.speed,ball.vz,ball.flags,ball.old_speed,ball.vx,ball.vy,ball.spin=0,0,0,-1,0,0,0
	shootout.side=shootout.single_side or (shootout.first_side~(shootout.kicks&1));shootout.power=0;shootout.target=-1;shootout.locked=false;shootout.wind=-1;shootout.flight_age=-1
	shootout.dive=-1;shootout.saved=false;shootout.landed=false;shootout.unreachable=false
	shootout.keeper_x=0x200<<16;shootout.keeper_z=0;shootout.keeper_pose=0x1563;shootout.shooter_pose=0x1550
	shootout.resolved=0;shootout.after=0;shootout.net=3;shootout.age=0
	-- 2d3b2 walks each side's paid-port mask on EVERY attempt,
	-- then exchanges shooter and keeper for the opposite end.
	local team<const>,opposition<const> = match.teams[shootout.side],match.teams[1-shootout.side]
	shootout.taker=team.count==2 and match.cup.pads[shootout.kicks&1] or team.first
	shootout.goalie=opposition.count==2 and match.cup.pads[shootout.kicks&1] or opposition.first
	shootout.shooter_kit=shootout.taker and shootout.taker.captain.kit or shootout.side
	shootout.keeper_kit=shootout.goalie and shootout.goalie.captain.kit or 1-shootout.side
	if shootout.taker then shootout.timer=299
	else
		local hi<const> = random.advance(match)
		shootout.aim_full=random.advance(match)&63<match.difficulty
		shootout.timer=90+(hi&63)
	end
	match.scroll_x=32;match.scroll_y=shootout.kicks==0 and 48 or 0
	match.tracking.height=128
	if shootout.kicks==0 then match.tracking.angle=0;match.tracking.focal=128 end
	camera.latch(match.tracking)
end
local begin<const> = function(match,side)
	-- 2d368: the lowest participating cabinet port owns the first row.
	local first<const> = match.cup.pads[0].actor and match.cup.pads[0] or match.cup.pads[1]
	local top<const>,bottom<const> = match.teams[first.side],match.teams[1-first.side]
	local shootout<const> = {kicks=0,us=0,fr=0,marks={},winner=0,single_side=side,first_side=first.side,
		top_name=top.count==2 and 8 or first.port,bottom_name=bottom.first and 2 or 3}
	match.shootout=shootout;setup(match,shootout)
	-- 2cee4: only a first regulation kick waits 45 ticks for the field
	-- transition. A paid series enters with bit 6 set and skips that wait.
	shootout.age=side and -47 or -2
end

-- 18702, at contact (not on button-down): take the current stick and the
-- previously latched meter. Both teams run the same ball integrator.
local strike<const> = function(match,shootout,keys)
	local cmd
	if shootout.taker then cmd=(~(keys>>shootout.taker.shift))&15 else cmd=commands[random.advance(match)%6] end
	local lr<const> = (cmd>>2)&3
	local target=(~lr)&3
	if target==3 then target=0 end
	local ball<const> = match.ball
	ball.speed=shootout.power<=48 and shootout.power or 104;ball.heading=direction[lr];ball.vz=0x280000
	if cmd&1==0 or (target==0 and shootout.power==112) then
		ball.vz=shootout.power<=48 and 0x140000 or 0x3c0000;target=target+4
	end
	shootout.target=target;shootout.flight_age=0;sound.play(cues.kick) -- 18752
end

local advance<const> = function(match,keys,tick)
	local shootout<const>,ball<const> = match.shootout,match.ball
	shootout.age=shootout.age+1
	if shootout.kicks==0 and shootout.age==(shootout.single_side and -46 or -1) then
		sound.stop_reactions()
		for seq=0x2c,0x2f do stands.stop(seq) end
		stands.start(0x3c) -- 2c96c / 2ca94, after the field stop list
	end
	if shootout.age<0 then
		if shootout.age==-1 then stands.stop(0x2e) end -- 2cf20
		return 0
	end
	if shootout.winner~=0 then
		shootout.after=shootout.after+1
		if shootout.after==60 then -- 1945c, common to all verdicts
			sound.play(cues.whistle);stands.stop(0x2c);stands.stop(0x2e)
		end
		local stop<const> = shootout.winner==both_out and 60 or 112
		if shootout.after==stop then
			music.band.stop();sound.use_slots(0,11)
			if shootout.winner==both_out then -- 19538, both sides lose their field records
				for port=0,1 do detach(match,match.cup.pads[port]) end
			end
		end
		return shootout.after==stop+1 and shootout.winner or 0
	end
	if shootout.next_kick then
		shootout.next_kick=shootout.next_kick-1
		if shootout.next_kick==1 then stands.stop(0x2e) end -- 2cf20, before the next actors
		if shootout.next_kick==0 then shootout.next_kick=nil;setup(match,shootout) end
		return 0
	end
	local kick_age<const> = shootout.age
	if shootout.kicks==0 and kick_age==1 then
		sound.use_slots(music.penalty.voices,11);music.band.start(music.penalty,apu.sample_sequence()) -- 2c9b2 / 2cade
	end
	if shootout.kicks==0 and kick_age==69 then sound.play(0x0b) end -- 23ce4 on opening PK banner
	local opening<const> = shootout.kicks==0 and 173 or 49
	if shootout.kicks==0 and kick_age>=2 and kick_age<78 then
		match.tracking.angle=2*(kick_age-1);match.tracking.focal=128+4*(kick_age-1);camera.latch(match.tracking)
	end
	if shootout.kicks==0 then
		if kick_age>=78 and kick_age<126 then match.scroll_y=125-kick_age
		elseif kick_age>=126 and kick_age<174 then match.scroll_y=kick_age-125 end
	elseif kick_age>0 and kick_age<=48 then match.scroll_y=kick_age end

	if shootout.wind<0 then
		local cycle<const> = kick_age%48
		shootout.shooter_pose=0x1550+((cycle<24 and cycle or 47-cycle)>>3)
		shootout.keeper_pose=0x1563+((cycle<24 and cycle or 47-cycle)>>3)
		if kick_age>=opening and not shootout.locked then
			shootout.power=shootout.power+2
			if shootout.power>112 then shootout.power=0 end
			shootout.timer=shootout.timer-1
			if shootout.taker then shootout.locked=(keys>>shootout.taker.shift)&48~=0 or shootout.timer<0
			else shootout.locked=(shootout.aim_full and shootout.power==110) or (shootout.timer<0 and shootout.power>=56) end
			if shootout.locked then
				-- af4 calls 2d1ae on the controller. A full-power strobe
				-- special-cases 112; its random low bits can leave the meter at 111.
				shootout.power=shootout.power+2
				if shootout.power>112 then shootout.power=0
				elseif shootout.power==112 and random.advance(match)&3~=0 then shootout.power=111 end
			end
		end
		if shootout.locked and cycle==0 then shootout.wind=0 end
	else shootout.wind=shootout.wind+1 end
	if shootout.wind<0 then return 0 end
	shootout.shooter_pose=0x1550+math.min(9,shootout.wind>>2)
	if shootout.wind>=40 then shootout.shooter_pose=shootout.wind<70 and 0x155a or (shootout.wind<78 and 0x155b or 0x155c) end
	if shootout.wind==33 then strike(match,shootout,keys) end
	if shootout.flight_age<0 then return 0 end
	keeper.advance(shootout,match,keys,tick)
	if shootout.resolved==0 then
		local reach<const> = shootout.dive>=0 and ((shootout.dive==3 and shootout.target~=4) or
			(not shootout.landed and shootout.dive_age>=((shootout.target>4 or shootout.dive==3) and 8 or 16)))
		if ball.y//65536<=0x300 then shootout.resolved=3;shootout.net=shootout.target;sound.play(cues.net_impact) -- 18ec6
		else
			ball_physics.advance(ball,tick)
			if ball.z//65536==0 then ball.speed=ball.speed>>1 end
			if reach and not shootout.unreachable and shootout.power~=112 and ball.y//65536<=0x500 then
				shootout.saved=true;shootout.save_at=shootout.dive_age;shootout.resolved=2;sound.play(cues.keeper_catch) -- 18b30
			elseif ball.speed==0 and ball.z//65536==0 then shootout.resolved=2 end
		end
		if shootout.resolved~=0 then -- 19552 chooses the reaction from power, result and human sides
			if shootout.power<=48 then sound.play(0x3b)
			elseif (shootout.taker and not shootout.goalie and shootout.resolved==2) or (shootout.goalie and not shootout.taker and shootout.resolved==3) then sound.play(0x39)
			else stands.start(0x3d) end
		end
		if shootout.resolved~=0 and not shootout.single_side then
			local index<const> = shootout.kicks>=10 and shootout.kicks&1 or shootout.kicks
			shootout.marks[index]=shootout.resolved==3 and 0 or 1
			if shootout.resolved==3 then
				if shootout.kicks&1==0 then shootout.us=shootout.us+1 else shootout.fr=shootout.fr+1 end
			end
		end
	else
		shootout.after=shootout.after+1
		if shootout.resolved==3 and shootout.after==60 then shootout.net=3 end
		if shootout.single_side then
			-- 2ca30 waits 61 ticks after a goal; 1917c/19368 and
			-- 19246 hold the result and restore the field. No second kick.
			local release<const> = shootout.resolved==3 and 61 or 1
			if shootout.after==release then stands.stop(0x2e);music.band.fade(apu.sample_sequence()) end -- 19168
			if shootout.after==release+211 then
				music.band.stop();sound.use_slots(0,11);stands.resume() -- 19246 -> 17a6c
				return shootout.resolved
			end
		elseif shootout.after==(shootout.resolved==3 and 241 or 121) then
			shootout.kicks=shootout.kicks+1;shootout.after=0
			local w<const> = verdict(shootout.kicks,shootout.us,shootout.fr)
			if w==1 or w==2 then
				shootout.winner=shootout.first_side==0 and w or 3-w
				for i=shootout.kicks,9 do shootout.marks[i]=2 end
				for port=0,1 do
					local pad<const> = match.cup.pads[port]
					if pad.actor and pad.side~=2-shootout.winner then detach(match,pad) end -- 194b4
				end
				music.band.fade(apu.sample_sequence()) -- 194c6
			elseif w==255 and shootout.taker and shootout.goalie then
				shootout.winner=both_out -- 1952a: whistle and hard stop, no fade, no extra pair
			else
				if w==255 then
					shootout.us=0;shootout.fr=0
					shootout.marks[0]=nil;shootout.marks[1]=nil
					for i=2,9 do shootout.marks[i]=2 end
				end
				shootout.next_kick=47
			end
		end
	end
	shootout.flight_age=shootout.flight_age+1
	return 0
end
return {begin=begin,advance=advance,verdict=verdict,both_out=both_out}

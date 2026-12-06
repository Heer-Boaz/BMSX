local sound<const> = require('game/sound')
local detach<const> = require('game/controls').detach
local apu<const> = require('cartlib/apu')
local music<const> = require('game/music')
local stands<const> = require('game/stands')
local both_out<const> = 3 -- 2cc34: both side pointers become -1, nobody qualifies
local ball<const> = require('game/ball')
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

local setup<const> = function(m,p)
	local b<const> = m.ball
	b.x,b.y,b.z=0x200<<16,0x1080<<16,0
	b.speed,b.vz,b.flags,b.old_speed,b.vx,b.vy,b.spin=0,0,0,-1,0,0,0
	p.side=p.single_side or (p.first_side~(p.kicks&1));p.power=0;p.target=-1;p.locked=false;p.wind=-1;p.flight_age=-1
	p.dive=-1;p.saved=false;p.landed=false;p.unreachable=false
	p.keeper_x=0x200<<16;p.keeper_z=0;p.keeper_pose=0x1563;p.shooter_pose=0x1550
	p.resolved=0;p.after=0;p.net=3;p.age=0
	-- 2d3b2 walks each side's paid-port mask on EVERY attempt,
	-- then exchanges shooter and keeper for the opposite end.
	local team<const>,opposition<const> = m.teams[p.side],m.teams[1-p.side]
	p.taker=team.count==2 and m.cup.pads[p.kicks&1] or team.first
	p.goalie=opposition.count==2 and m.cup.pads[p.kicks&1] or opposition.first
	p.shooter_kit=p.taker and p.taker.captain.kit or p.side
	p.keeper_kit=p.goalie and p.goalie.captain.kit or 1-p.side
	if p.taker then p.timer=299
	else
		local hi<const> = random.advance(m)
		p.aim_full=random.advance(m)&63<m.difficulty
		p.timer=90+(hi&63)
	end
	m.scroll_x=32;m.scroll_y=p.kicks==0 and 48 or 0
	m.tracking.height=128
	if p.kicks==0 then m.tracking.angle=0;m.tracking.focal=128 end
	camera.latch(m.tracking)
end
local begin<const> = function(m,side)
	-- 2d368: the lowest participating cabinet port owns the first row.
	local first<const> = m.cup.pads[0].actor and m.cup.pads[0] or m.cup.pads[1]
	local top<const>,bottom<const> = m.teams[first.side],m.teams[1-first.side]
	local p<const> = {kicks=0,us=0,fr=0,marks={},winner=0,single_side=side,first_side=first.side,
		top_name=top.count==2 and 8 or first.port,bottom_name=bottom.first and 2 or 3}
	m.shootout=p;setup(m,p)
	-- 2cee4: only a first regulation kick waits 45 ticks for the field
	-- transition. A paid series enters with bit 6 set and skips that wait.
	p.age=side and -47 or -2
end

-- 18702, at contact (not on button-down): take the current stick and the
-- previously latched meter. Both teams run the same ball integrator.
local strike<const> = function(m,p,keys)
	local cmd
	if p.taker then cmd=(~(keys>>p.taker.shift))&15 else cmd=commands[random.advance(m)%6] end
	local lr<const> = (cmd>>2)&3
	local target=(~lr)&3
	if target==3 then target=0 end
	local b<const> = m.ball
	b.speed=p.power<=48 and p.power or 104;b.heading=direction[lr];b.vz=0x280000
	if cmd&1==0 or (target==0 and p.power==112) then
		b.vz=p.power<=48 and 0x140000 or 0x3c0000;target=target+4
	end
	p.target=target;p.flight_age=0;sound.play(0x1a) -- 18752
end

local advance<const> = function(m,keys,tick)
	local p<const>,b<const> = m.shootout,m.ball
	p.age=p.age+1
	if p.kicks==0 and p.age==(p.single_side and -46 or -1) then
		sound.stop_reactions()
		for seq=0x2c,0x2f do stands.stop(seq) end
		stands.start(0x3c) -- 2c96c / 2ca94, after the field stop list
	end
	if p.age<0 then
		if p.age==-1 then stands.stop(0x2e) end -- 2cf20
		return 0
	end
	if p.winner~=0 then
		p.after=p.after+1
		if p.after==60 then -- 1945c, common to all verdicts
			sound.play(0x22);stands.stop(0x2c);stands.stop(0x2e)
		end
		local stop<const> = p.winner==both_out and 60 or 112
		if p.after==stop then
			music.band.stop();sound.use_slots(0,11)
			if p.winner==both_out then -- 19538, both sides lose their field records
				for port=0,1 do detach(m,m.cup.pads[port]) end
			end
		end
		return p.after==stop+1 and p.winner or 0
	end
	if p.next_kick then
		p.next_kick=p.next_kick-1
		if p.next_kick==1 then stands.stop(0x2e) end -- 2cf20, before the next actors
		if p.next_kick==0 then p.next_kick=nil;setup(m,p) end
		return 0
	end
	local a<const> = p.age
	if p.kicks==0 and a==1 then
		sound.use_slots(music.penalty.voices,11);music.band.start(music.penalty,apu.sample_sequence()) -- 2c9b2 / 2cade
	end
	if p.kicks==0 and a==69 then sound.play(0x0b) end -- 23ce4 on opening PK banner
	local opening<const> = p.kicks==0 and 173 or 49
	if p.kicks==0 and a>=2 and a<78 then
		m.tracking.angle=2*(a-1);m.tracking.focal=128+4*(a-1);camera.latch(m.tracking)
	end
	if p.kicks==0 then
		if a>=78 and a<126 then m.scroll_y=125-a
		elseif a>=126 and a<174 then m.scroll_y=a-125 end
	elseif a>0 and a<=48 then m.scroll_y=a end

	if p.wind<0 then
		local cycle<const> = a%48
		p.shooter_pose=0x1550+((cycle<24 and cycle or 47-cycle)>>3)
		p.keeper_pose=0x1563+((cycle<24 and cycle or 47-cycle)>>3)
		if a>=opening and not p.locked then
			p.power=p.power+2
			if p.power>112 then p.power=0 end
			p.timer=p.timer-1
			if p.taker then p.locked=(keys>>p.taker.shift)&48~=0 or p.timer<0
			else p.locked=(p.aim_full and p.power==110) or (p.timer<0 and p.power>=56) end
			if p.locked then
				-- af4 calls 2d1ae on the controller. A full-power strobe
				-- special-cases 112; its random low bits can leave the meter at 111.
				p.power=p.power+2
				if p.power>112 then p.power=0
				elseif p.power==112 and random.advance(m)&3~=0 then p.power=111 end
			end
		end
		if p.locked and cycle==0 then p.wind=0 end
	else p.wind=p.wind+1 end
	if p.wind<0 then return 0 end
	p.shooter_pose=0x1550+math.min(9,p.wind>>2)
	if p.wind>=40 then p.shooter_pose=p.wind<70 and 0x155a or (p.wind<78 and 0x155b or 0x155c) end
	if p.wind==33 then strike(m,p,keys) end
	if p.flight_age<0 then return 0 end
	keeper.advance(p,m,keys,tick)
	if p.resolved==0 then
		local reach<const> = p.dive>=0 and ((p.dive==3 and p.target~=4) or
			(not p.landed and p.dive_age>=((p.target>4 or p.dive==3) and 8 or 16)))
		if b.y//65536<=0x300 then p.resolved=3;p.net=p.target;sound.play(0x26) -- 18ec6
		else
			ball.advance(b,tick)
			if b.z//65536==0 then b.speed=b.speed>>1 end
			if reach and not p.unreachable and p.power~=112 and b.y//65536<=0x500 then
				p.saved=true;p.save_at=p.dive_age;p.resolved=2;sound.play(0x1f) -- 18b30
			elseif b.speed==0 and b.z//65536==0 then p.resolved=2 end
		end
		if p.resolved~=0 then -- 19552 chooses the reaction from power, result and human sides
			if p.power<=48 then sound.play(0x3b)
			elseif (p.taker and not p.goalie and p.resolved==2) or (p.goalie and not p.taker and p.resolved==3) then sound.play(0x39)
			else stands.start(0x3d) end
		end
		if p.resolved~=0 and not p.single_side then
			local index<const> = p.kicks>=10 and p.kicks&1 or p.kicks
			p.marks[index]=p.resolved==3 and 0 or 1
			if p.resolved==3 then
				if p.kicks&1==0 then p.us=p.us+1 else p.fr=p.fr+1 end
			end
		end
	else
		p.after=p.after+1
		if p.resolved==3 and p.after==60 then p.net=3 end
		if p.single_side then
			-- 2ca30 waits 61 ticks after a goal; 1917c/19368 and
			-- 19246 hold the result and restore the field. No second kick.
			local release<const> = p.resolved==3 and 61 or 1
			if p.after==release then stands.stop(0x2e);music.band.fade(apu.sample_sequence()) end -- 19168
			if p.after==release+211 then
				music.band.stop();sound.use_slots(0,11);stands.resume() -- 19246 -> 17a6c
				return p.resolved
			end
		elseif p.after==(p.resolved==3 and 241 or 121) then
			p.kicks=p.kicks+1;p.after=0
			local w<const> = verdict(p.kicks,p.us,p.fr)
			if w==1 or w==2 then
				p.winner=p.first_side==0 and w or 3-w
				for i=p.kicks,9 do p.marks[i]=2 end
				for port=0,1 do
					local pad<const> = m.cup.pads[port]
					if pad.actor and pad.side~=2-p.winner then detach(m,pad) end -- 194b4
				end
				music.band.fade(apu.sample_sequence()) -- 194c6
			elseif w==255 and p.taker and p.goalie then
				p.winner=both_out -- 1952a: whistle and hard stop, no fade, no extra pair
			else
				if w==255 then
					p.us=0;p.fr=0
					p.marks[0]=nil;p.marks[1]=nil
					for i=2,9 do p.marks[i]=2 end
				end
				p.next_kick=47
			end
		end
	end
	p.flight_age=p.flight_age+1
	return 0
end
return {begin=begin,advance=advance,verdict=verdict,both_out=both_out}

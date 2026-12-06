local controls<const> = require('game/controls')
local available<const> = require('game/relations').available
local actors<const> = require('game/card_actors')
local info<const> = require('game/player_info')
local geo<const> = require('game/geometry')
local music<const> = require('game/music')
local apu<const> = require('cartlib/apu')
local stands<const> = require('game/stands')
local sound<const> = require('game/sound')
local divs<const> = require('game/words').divs
local slide<const> = require('game/score').slide
local wait<const> = coroutine.yield
local whistle<const>: *u16 = require('game/poses').program+62
rodata card: u16[] = {6,0x1289,6,0x128a,64,0x128b,6,0x128a,6,0x1289,0}

-- 20926 / 20e8c / 214da: the official whistles, walks to the
-- offender (one body length short), faces him, then raises the card.
local show<const> = function(m,g)
	local r<const>,a<const> = m.ref,g.offender
	r.facing=g.heading;r.mode=2
	for pc=0,4,2 do
		r.pose=whistle[pc+1]
		for left=whistle[pc],1,-1 do
			if left==20 then sound.play(0x22) end
			wait()
		end
	end
	local x<const>,y<const> = r.x//65536,r.y//65536
	local dx<const>,dy<const> = a.x-x,a.y+(a.y>=y and -256 or 256)-y
	local h<const>,d<const> = geo.polar(dx,dy)
	local n<const> = d//32
	r.mode=9;r.cycle=0
	if n>0 then
		local vx<const>,vy<const> = divs(dx<<16,n),divs(dy<<16,n)
		local frac=0;r.x=x<<16;r.y=y<<16
		for i=1,n do
			r.x,r.y=r.x+vx,r.y+vy;frac=frac+37449
			if frac>=65536 then r.cycle=(r.cycle+4)&31;frac=frac-65536 end
			r.facing=geo.turn_toward(r.facing,h);wait()
		end
	end
	r.facing=a.y>=r.y//65536 and 64 or 192;r.mode=12;g.raised=true
	info.publish(m,a) -- 20986: only once the official has reached the offender
	for pc=0,8,2 do
		r.pose=card[pc+1]
		for i=1,card[pc] do wait() end
	end
	r.mode=0;r.remaining=0;r.show=nil
end

-- Task 31 runs concurrently with the protesting actors and the exit.
-- Its signed playfield motion and its voice have their own issue tick.
local announce<const> = function(g,id,cue)
	g.banner=id;g.cue=cue;g.age=0
end
local overlay<const> = function(m,g)
	if not g.banner then return end
	local n<const> = g.age
	if n>120 then m.score.caption=0;g.banner=nil;return end
	m.score.caption=g.banner;m.score.slide=-slide(n)
	if n==40 then sound.play(g.cue) end
	g.age=n+1
end

-- d0c6: the first two records have fixed kickoff jobs. Dismiss their
-- player, NOT the kickoff job: move a surviving player's record there.
local dismiss<const> = function(m,a)
	local gone=a
	if a.slot<2 then
		for i=a.side*11+3,a.side*11+10 do
			local p<const> = m.players[i]
			if not p.sent_off then gone=p;break end
		end
		a.x,a.y,a.kit=gone.x,gone.y,gone.kit;a.captain=nil
		-- d108 replaces the formation role, not the goal/foul bytes at +18/+19.
		a.role,a.lanes,a.receivers=gone.role,gone.lanes,gone.receivers
	end
	gone.sent_off=true;gone.has_ball=false;gone.set_task=nil
	for i=1,22 do
		local p<const> = m.players[i]
		if p.receiver==gone then p.receiver=nil end
	end
	if gone.control then
		for i=a.side*11+1,a.side*11+10 do
			local next<const> = m.players[i]
			if not next.control and not next.sent_off then controls.assign(gone.control,next);break end
		end
	end
end

-- 1aec0/1af34 checks the controller's foul byte, NOT a pair of yellows
-- on the same actor. The two counts have different owners.
local run<const> = function(m,g)
	local a<const>,c<const> = g.offender,m.tracking
	sound.use_slots(music.foul.voices,11);sound.play(0x38)
	while not available(a) do wait() end -- 1aca2, before showing the card
	local team<const> = m.teams[a.side]
	a.fouls=(a.fouls+1)&255;team.fouls=(team.fouls+1)&255
	local n=team.fouls
	if g.officiated then g.officiated.fouls=(g.officiated.fouls+1)&255;n=g.officiated.fouls end
	g.red=team.dismissals<4 and (n==3 or n==6 or n==9)
	c.lock=a;c.locked=true;c.offset_y=48;g.closeup=true
	a.set_task=coroutine.wrap(actors.cautioned)
	m.ref.show=coroutine.wrap(show)
	-- 1af9c: FOUL begins on the yellow decision, not on the card pose.
	if not g.red then music.band.start(music.foul,apu.sample_sequence()) end
	announce(g,10,3);repeat wait() until not g.banner
	if not g.red then
		-- Task 31: first announcement acknowledged at +124; its second
		-- presentation starts at +126. Task 30 resumes the dwell at +249.
		for i=1,4 do wait() end
		announce(g,11,5);repeat wait() until not g.banner
		wait()
		m.score.info.name=nil -- 1afc8, when task 31 acknowledges the yellow caption
		for i=1,60 do wait() end
		g.release_actor=true;music.band.stop() -- 1aff2, +309
	else
		-- Red launches the next caption directly at +124 (1b03a).
		for i=1,2 do wait() end
		stands.start(0x3e);stands.start(0x3c);stands.start(0x6b) -- 1b050..1b068
		actors.gather(m,g)
		-- 1b0ac..1b0e2: the second signal waits for the first
		-- protester, then for the remaining group (at most 281 ticks).
		announce(g,12,6)
		local group<const> = g.protesters
		repeat wait() until g.protesters~=group
		for i=1,281 do if g.protesters==0 then break end;wait() end
		for i=1,120 do wait() end
		-- 1b0f2..1b10c: the protest crowd stops; EXIT begins here.
		stands.stop(0x2f);music.band.start(music.exit,apu.sample_sequence())
		team.dismissals=team.dismissals+1
		g.release_actor=true;announce(g,13,0x4d)
		while not g.exited do wait() end
		m.score.info.name=nil -- 1b14e, off the pitch, before the remaining dwell
		g.leave_group=true
		for i=1,g.exit_wait+2 do wait() end
		dismiss(m,a);music.band.stop() -- 1b186
	end
	sound.use_slots(0,11)
	for i=1,30 do wait() end
	g.closeup=false;g.ready=true
end
return {run=run,overlay=overlay}

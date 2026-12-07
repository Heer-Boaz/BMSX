local cues<const> = require('audio/field_cues')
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
local show<const> = function(match,restart)
	local r<const>,offender<const> = match.ref,restart.offender
	r.facing=restart.heading;r.mode=2
	for pc=0,4,2 do
		r.pose=whistle[pc+1]
		for left=whistle[pc],1,-1 do
			if left==20 then sound.play(cues.whistle) end
			wait()
		end
	end
	local x<const>,y<const> = r.x//65536,r.y//65536
	local dx<const>,dy<const> = offender.x-x,offender.y+(offender.y>=y and -256 or 256)-y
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
	r.facing=offender.y>=r.y//65536 and 64 or 192;r.mode=12;restart.raised=true
	info.publish(match,offender) -- 20986: only once the official has reached the offender
	for pc=0,8,2 do
		r.pose=card[pc+1]
		for i=1,card[pc] do wait() end
	end
	r.mode=0;r.remaining=0;r.show=nil
end

-- Task 31 runs concurrently with the protesting actors and the exit.
-- Its signed playfield motion and its voice have their own issue tick.
local announce<const> = function(restart,id,cue)
	restart.banner=id;restart.cue=cue;restart.age=0
end
local overlay<const> = function(match,restart)
	if not restart.banner then return end
	local n<const> = restart.age
	if n>120 then match.score.caption=0;restart.banner=nil;return end
	match.score.caption=restart.banner;match.score.slide=-slide(n)
	if n==40 then sound.play(restart.cue) end
	restart.age=n+1
end

-- d0c6: the first two records have fixed kickoff jobs. Dismiss their
-- player, NOT the kickoff job: move a surviving player's record there.
local dismiss<const> = function(match,offender)
	local gone=offender
	if offender.slot<2 then
		for i=offender.side*11+3,offender.side*11+10 do
			local p<const> = match.players[i]
			if not p.sent_off then gone=p;break end
		end
		offender.x,offender.y,offender.kit=gone.x,gone.y,gone.kit;offender.captain=nil
		-- d108 replaces the formation role, not the goal/foul bytes at +18/+19.
		offender.role,offender.lanes,offender.receivers=gone.role,gone.lanes,gone.receivers
	end
	gone.sent_off=true;gone.has_ball=false;gone.set_task=nil
	for i=1,22 do
		local p<const> = match.players[i]
		if p.receiver==gone then p.receiver=nil end
	end
	if gone.control then
		for i=offender.side*11+1,offender.side*11+10 do
			local next<const> = match.players[i]
			if not next.control and not next.sent_off then controls.assign(gone.control,next);break end
		end
	end
end

-- 1aec0/1af34 checks the controller's foul byte, NOT a pair of yellows
-- on the same actor. The two counts have different owners.
local run<const> = function(match,restart)
	local offender<const>,c<const> = restart.offender,match.tracking
	sound.use_slots(music.foul.voices,11);sound.play(0x38)
	while not available(offender) do wait() end -- 1aca2, before showing the card
	local team<const> = match.teams[offender.side]
	offender.fouls=(offender.fouls+1)&255;team.fouls=(team.fouls+1)&255
	local n=team.fouls
	if restart.officiated then restart.officiated.fouls=(restart.officiated.fouls+1)&255;n=restart.officiated.fouls end
	restart.red=team.dismissals<4 and (n==3 or n==6 or n==9)
	c.lock=offender;c.locked=true;c.offset_y=48;restart.closeup=true
	offender.set_task=coroutine.wrap(actors.cautioned)
	match.ref.show=coroutine.wrap(show)
	-- 1af9c: FOUL begins on the yellow decision, not on the card pose.
	if not restart.red then music.band.start(music.foul,apu.sample_sequence()) end
	announce(restart,10,3);repeat wait() until not restart.banner
	if not restart.red then
		-- Task 31: first announcement acknowledged at +124; its second
		-- presentation starts at +126. Task 30 resumes the dwell at +249.
		for i=1,4 do wait() end
		announce(restart,11,5);repeat wait() until not restart.banner
		wait()
		match.score.info.name=nil -- 1afc8, when task 31 acknowledges the yellow caption
		for i=1,60 do wait() end
		restart.release_actor=true;music.band.stop() -- 1aff2, +309
	else
		-- Red launches the next caption directly at +124 (1b03a).
		for i=1,2 do wait() end
		stands.start(0x3e);stands.start(0x3c);stands.start(0x6b) -- 1b050..1b068
		actors.gather(match,restart)
		-- 1b0ac..1b0e2: the second signal waits for the first
		-- protester, then for the remaining group (at most 281 ticks).
		announce(restart,12,6)
		local group<const> = restart.protesters
		repeat wait() until restart.protesters~=group
		for i=1,281 do if restart.protesters==0 then break end;wait() end
		for i=1,120 do wait() end
		-- 1b0f2..1b10c: the protest crowd stops; EXIT begins here.
		stands.stop(0x2f);music.band.start(music.exit,apu.sample_sequence())
		team.dismissals=team.dismissals+1
		restart.release_actor=true;announce(restart,13,0x4d)
		while not restart.exited do wait() end
		match.score.info.name=nil -- 1b14e, off the pitch, before the remaining dwell
		restart.leave_group=true
		for i=1,restart.exit_wait+2 do wait() end
		dismiss(match,offender);music.band.stop() -- 1b186
	end
	sound.use_slots(0,11)
	for i=1,30 do wait() end
	restart.closeup=false;restart.ready=true
end
return {run=run,overlay=overlay}

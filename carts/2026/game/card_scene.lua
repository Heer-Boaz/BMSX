local rng<const> = require('game/random').advance
local cues<const> = require('audio/field_cues')
local controls<const> = require('game/controls')
local available<const> = require('game/relations').available
local music<const> = require('game/music')
local apu<const> = require('cartlib/apu')
local stands<const> = require('game/stands')
local sound<const> = require('game/sound')
local slide<const> = require('content/announcements').slide
local wait<const> = coroutine.yield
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

-- 1ae40/1ae86: choose teammates by Manhattan distance to the referee
-- (ties go to the last record); retain the sign/side of each running actor.
local gather_protesters<const> = function(match,restart)
	local footballer<const>,official<const> = restart.offender,match.referee
	local count=rng(match)&3
	if count==3 then count=1 end
	restart.protesters=count+1
	for n=0,count do
		local best,closest_distance=nil,65535
		for i=footballer.side*11+1,footballer.side*11+10 do
			local teammate<const> = match.players[i]
			if teammate~=footballer and not teammate.sent_off and not teammate.set_task then
				local distance<const> = math.abs(teammate.x-official.x//65536)+math.abs(teammate.y-official.y//65536)
				if distance<=closest_distance then closest_distance,best=distance,teammate end
			end
		end
		best.protest=n;best.set_task=coroutine.wrap(best.protest_card)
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
	offender.set_task=coroutine.wrap(offender.receive_card)
	restart.card_requested=true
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
		gather_protesters(match,restart)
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

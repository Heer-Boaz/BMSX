local routines<const> = require('rules/celebration')
local ball_flags<const> = require('rules/ball_flags')
local match_phase<const> = require('rules/match_phase')
local stands<const> = require('game/stands')
local sound<const> = require('game/sound')
local music<const> = require('game/music')
local apu<const> = require('cartlib/apu')
local sample_sequence<const>: *word = apu.sample_sequence
local announcements<const> = require('content/announcements')
local slide<const> = announcements.slide
local cues<const> = require('audio/field_cues')
local expressions<const> = require('content/captain_reactions')
local s16<const> = require('game/words').signed16

local panel<const> = function(channel)
	local p<const> = {channel=channel,frame=-1}
	p.play={target=p}
	return p
end

-- 1f53e/1f57e: one player, default cabinet time, USA v France.
local new<const> = function()
	return {goals={[0]=0,0},minutes=1,seconds=30,fraction=54,side=0,kind=0,
		flag=0,flag_fraction=65535,info={issue=0},powered=false,
		zoom=-1,last_zoom=-1,slide=0,caption=0,large=false,
		bench_command={[0]=0,0},panels={[0]=panel('home_coach'),panel('away_coach')}}
end

local flags<const> = function(s)
	local next<const> = s.flag_fraction+0x2492
	if next>=65536 then s.flag=(s.flag+2)%3 end
	s.flag_fraction=next&65535
end

-- The portrait belongs to the seat, not the currently controlled actor.
-- The same channel follows the captain on the field and the result card.
local portrait<const> = function(timelines,pad,expression)
	if pad.face==expression then
		if expression~='idle' then timelines:advance(pad.portrait_channel) end
		return
	end
	pad.face=expression
	if expression=='idle' then
		timelines:stop(pad.portrait_channel)
		pad.portrait=pad.member
	else
		timelines:register(pad.portrait_channel,expressions[expression][pad.member])
		timelines:play(pad.portrait_channel,pad.portrait_play)
	end
end

local clock<const> = function(s)
	if s.minutes==0 and s.seconds==0 then return end
	if s.fraction~=0 then s.fraction=s.fraction-1;return end
	s.fraction=54
	if s.seconds~=0 then s.seconds=s.seconds-1 else s.minutes=s.minutes-1;s.seconds=59 end
end

-- 3be6/3c34: the field actors start during the hold of "1ST GAME".
-- "KICK OFF" runs to completion before the live ball is released.
local opening<const> = function(match)
	local s<const>,tick<const> = match.score,match.tick
	if tick==-26 then sound.play(match.is_final and 0x90 or 0x88+match.round)
	elseif tick==158 then sound.play(cues.kickoff) end -- 23cd2: cue AFTER the sign has slid in
	if tick>=-66 and tick<=54 then s.caption=1;s.slide=slide(66+tick)
	elseif tick>=118 and tick<=238 then s.caption=2;s.slide=slide(tick-118)
	else s.caption=0 end
end

-- 16e78..16fb6: team score follows the GOAL PLANE, individual credit
-- follows the last player to play the ball. A deflection need not agree.
local award<const> = function(match,tick)
	local s<const>,b<const> = match.score,match.ball
	local side<const> = b.x<0 and 0 or 1
	s.goals[side]=(s.goals[side]+1)&65535
	s.caption=0;s.milestone=nil;s.side=side;s.presentation=nil
	-- 16e42 latches a direct powered crossing; a keeper impact has
	-- already latched 411d4a before its task cleared both ball bits.
	if b.flags&ball_flags.power_mask~=0 then s.powered=true end
	if match.owner.side~=side then s.kind=routines.own_goal
	else
		match.owner.goals=(match.owner.goals+1)&255
		-- 16fb2..16fc6: exactly the THIRD and SIXTH for this field
		-- record, not a series, team total or joystick's career score.
		s.milestone=announcements.milestones[match.owner.goals]
		-- 17024..17054: dribbling reads the actor controller; for a
		-- free ball use the controller latched by the releasing kick.
		local scorer
		if b.flags&ball_flags.held~=0 then scorer=match.owner.control else scorer=b.released_by end
		if scorer then
			scorer.goals=(scorer.goals+1)&65535;scorer.total=(scorer.total+1)&65535
		end
		if s16(s.goals[side]-s.goals[1-side])==1 and s.minutes==0 and s.seconds<=30 then s.kind=routines.late_lead
		else s.kind=routines.slide+((tick&65535)%6) end
	end
	b.flags=(b.flags|0x880)&0xfffd
	stands.start(0x3c) -- 16e58
	if s.kind~=routines.own_goal then
		-- 16fd2 indexes 16faa with the SCORING TEAM's total modulo 3.
		stands.start(0x3d)
		local which<const> = s.goals[side]%3
		if which==0 then stands.start(0x3f) elseif which==2 then sound.play(0x38) end
		-- The rear net (26) remains a field effect, not a PA voice.
		-- 16ff8..17022: even TEAM goals call GOAL GOAL first. A
		-- Super takes its own branch regardless of team or personal tally.
		if s.powered then music.band.start(music.super_goal,*sample_sequence)
		elseif s.goals[side]&1==0 then music.band.start(music.even_goal,*sample_sequence)
		else music.announcer.start(music.goal_call,*sample_sequence) end
	end
	match.net.zone=0x87;match.phase=match_phase.goal_celebration;match.cheer=0 -- 16e4e starts task 35
	match.restart={net_ticks=30,scorer_ready=false,started=false,active=false,pending=0,back=0,wide=0,raised=false,barrier=0,row=0,
		x=0,y=0,delay=-2,spotted=false,partner=nil,pair_ready=false,pair_wait=true,paired=false}
	s.zoom=-1;s.last_zoom=-1;s.large=false
	for team=0,1 do match.teams[team].goalkeeper.state_machines:dispatch('goal') end
end

return {portrait=portrait,new=new,flags=flags,clock=clock,opening=opening,award=award}

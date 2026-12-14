local ball_flags<const> = require('rules/ball_flags')
local match_phase<const> = require('rules/match_phase')
local stands<const> = require('game/stands')
local sound<const> = require('game/sound')
local music<const> = require('game/music')
local apu<const> = require('cartlib/apu')
local info<const> = require('game/player_info')
local expressions<const> = require('content/captain_reactions')
local reactions<const> = require('content/coach_reactions')
local s16<const> = require('game/words').signed16

local panel<const> = function(channel)
	local p<const> = {channel=channel,frame=-1}
	p.play={target=p}
	return p
end

-- 1f53e/1f57e: one player, default cabinet time, USA v France.
local new<const> = function()
	return {goals={[0]=0,0},minutes=1,seconds=30,fraction=54,side=0,kind=0,
		flag=0,flag_fraction=65535,info={issue=0},milestone=0,powered=false,
		wait=0,command=0,age=0,zoom=-1,last_zoom=-1,slide=0,caption=0,large=false,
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

-- 23ab0/23ad2: move by eight pixels per game tick, hold for 40
-- before continuing in the same direction. Command sign chooses direction.
local slide<const> = function(age)
	if age<40 then return 320-8*age end
	if age<=80 then return 0 end
	return (80-age)*8
end

-- 3be6/3c34: the field actors start during the hold of "1ST GAME".
-- "KICK OFF" runs to completion before the live ball is released.
local opening<const> = function(match)
	local s<const>,tick<const> = match.score,match.tick
	if tick==-26 then sound.play(match.is_final and 0x90 or 0x88+match.round)
	elseif tick==158 then sound.play(0x95) end -- 23cd2: cue AFTER the sign has slid in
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
	s.caption=0;s.milestone=0;s.side=side;s.wait=30;s.command=0;s.age=0
	-- 16e42 latches a direct powered crossing; a keeper impact has
	-- already latched 411d4a before its task cleared both ball bits.
	if b.flags&ball_flags.power_mask~=0 then s.powered=true end
	if match.owner.side~=side then s.kind=-1
	else
		match.owner.goals=(match.owner.goals+1)&255
		-- 16fb2..16fc6: exactly the THIRD and SIXTH for this field
		-- record, not a series, team total or joystick's career score.
		if match.owner.goals==3 then s.milestone=0x13 elseif match.owner.goals==6 then s.milestone=0x14 end
		-- 17024..17054: dribbling reads the actor controller; for a
		-- free ball use the controller latched by the releasing kick.
		local scorer
		if b.flags&ball_flags.held~=0 then scorer=match.owner.control else scorer=b.released_by end
		if scorer then
			scorer.goals=(scorer.goals+1)&65535;scorer.total=(scorer.total+1)&65535
		end
		if s16(s.goals[side]-s.goals[1-side])==1 and s.minutes==0 and s.seconds<=30 then s.kind=1
		else s.kind=2+((tick&65535)%6) end
	end
	b.flags=(b.flags|0x880)&0xfffd
	stands.start(0x3c) -- 16e58
	if s.kind~=-1 then
		-- 16fd2 indexes 16faa with the SCORING TEAM's total modulo 3.
		sound.use_slots(0,7)
		stands.start(0x3d)
		local which<const> = s.goals[side]%3
		if which==0 then stands.start(0x3f) elseif which==2 then sound.play(0x38) end
		-- The rear net (26) remains a field effect, not a PA voice.
		-- 16ff8..17022: even TEAM goals call GOAL GOAL first. A
		-- Super takes its own branch regardless of team or personal tally.
		if s.powered then music.band.start(music.super_goal,apu.sample_sequence())
		elseif s.goals[side]&1==0 then music.band.start(music.even_goal,apu.sample_sequence())
		else music.announcer.start(music.goal_call,apu.sample_sequence()) end
	end
	match.net.zone=0x87;match.phase=match_phase.goal_celebration;match.cheer=0 -- 16e4e starts task 35
	match.restart={active=false,pending=0,back=0,wide=0,raised=false,barrier=0,row=0,
		x=0,y=0,delay=-2,spotted=false,partner=nil,pair_ready=false,pair_wait=true,paired=false}
	s.zoom=-1;s.last_zoom=-1;s.large=false
	for team=0,1 do match.teams[team].goalkeeper.state_machines:dispatch('goal') end
end

-- The touchline actors react immediately. The close-ups start later,
-- when the scoreboard admits the two panels.
local panels<const> = function(s)
	for side=0,1 do
		local d<const> = s16(s.goals[side]-s.goals[1-side])
		local p<const> = s.panels[side]
		if side==s.side then p.action=d<=1 and reactions.goal or reactions.celebrate
		elseif d>0 or d< -2 then p.action=reactions.concede
		else p.action=d== -2 and reactions.two_down or reactions.disappointed end
		s.bench_command[side]=side==s.side and (d<=1 and 4 or 5) or (p.action==reactions.concede and 2 or 3)
	end
end

local animate_panels<const> = function(match)
	local s<const>,timelines<const> = match.score,match.timelines
	for side=0,1 do
		local p<const> = s.panels[side]
		if s.age==34 then
			timelines:register(p.channel,reactions.clips[p.action])
			p.playback=timelines:play(p.channel,p.play)
		elseif p.playback.playing then
			timelines:advance(p.channel)
		end
	end
end

local hide_panels<const> = function(match)
	for side=0,1 do
		local p<const> = match.score.panels[side]
		match.timelines:stop(p.channel)
		p.frame=-1
	end
end

-- 1725e/17282: both neutral coach panels and the signed KICK OFF
-- use the existing overlay tasks, after every field player reports ready.
local kickoff<const> = function(s)
	s.command=5;s.age=0
	for side=0,1 do
		local p<const> = s.panels[side]
		s.bench_command[side]=1;p.action=reactions.kickoff
	end
end

-- Tasks 30/31/33: the goal letters and slide use the arcade game clock,
-- not the BMSX refresh. No capture is replayed. A regular goal waits
-- for the scorer's current move before dispatching the two screen tasks.
local advance<const> = function(match,busy)
	local s<const> = match.score
	if s.command==0 then
		if s.wait>0 then
			s.wait=s.wait-1
			if s.wait~=0 then return end
			if s.kind~=-1 then match.ball.flags=match.ball.flags&0xfcff end
		end
		if s.kind~=-1 and s.wait==0 then
			if not busy then s.wait=-1 end
			return
		end
		s.command=s.kind==-1 and 2 or 1;s.age=0;panels(s)
		return
	end
	if s.command==4 then return end
	s.last_zoom=s.zoom
	s.age=s.age+1
	local age<const> = s.age
	if s.command==1 or s.command==2 then
		local own<const> = s.command==2
		local stop<const> = own and 178 or 132
		if age>=34 and age<=stop then animate_panels(match)
		elseif age==stop+1 then hide_panels(match) end
		if not own then
			-- 170e8..17100: thirty ticks from the GOAL command, NOT
			-- from the plane crossing, with the original 7E still sounding.
			if age==30 and not s.powered and s.goals[s.side]&1==0 then
				music.announcer.start(music.goal_call,apu.sample_sequence())
			end
			if age>=3 and age<35 then s.zoom=254-(age-3)*8
			elseif age>=55 and age<99 then
				local bounce<const> = (age-55)%22;s.zoom=6*math.min(bounce,22-bounce)
			elseif age>=99 and age<131 then s.zoom=(age-99)*8
			elseif age==131 then s.zoom=-1
			elseif age==132 then
				info.publish(match,match.owner) -- 17118: the small panel precedes the next PF command
				if s.milestone~=0 then s.command=s.milestone;s.age=0 end
			end
		end
		if own and age==178 then s.bench_command[0],s.bench_command[1]=1,1 end
		if age==stop+2 then s.command=3;s.age=0 end
	elseif s.command==5 then
		if age==43 then sound.play(0x95) end -- 23dc8, conceding kickoff
		if age>=3 and age<124 then
			s.caption=2;s.slide=(s.side==0 and 1 or -1)*slide(age-3)
		end
		if age>=34 and age<124 then animate_panels(match) end
		if age==124 then
			hide_panels(match);s.caption=0;s.command=6
		end
	elseif s.command==3 or s.command==0x13 or s.command==0x14 then
		-- 1711e..17144: task 31 prints HAT-TRICK / DOUBLE HAT-TRICK
		-- first. The large result cannot start until that task clears 27c8.
		local milestone<const> = s.command~=3
		if milestone then
			if age==1 then hide_panels(match)
			elseif age==43 then sound.play(s.command==0x13 and 0x0e or 0x4a) end
		end
		-- 23914 / 23ab0 / 23b00: enter over 40 ticks, hold for 40,
		-- then leave on the opposite edge. Team 1 issues a negative command.
		if age>=3 and age<=124 then
			s.large=not milestone
			local n<const> = age-3
			local x<const> = slide(n)
			s.slide=s.side==0 and -x or x
		elseif age==125 then
			s.large=false
			if milestone then s.command=3;s.age=0 else s.command=4 end
		end
	end
end
return {portrait=portrait,slide=slide,new=new,flags=flags,clock=clock,opening=opening,award=award,advance=advance,kickoff=kickoff}

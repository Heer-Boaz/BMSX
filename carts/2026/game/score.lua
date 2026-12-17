local ball_flags<const> = require('rules/ball_flags')

local panel<const> = function(channel)
	local p<const> = {channel=channel,frame=-1}
	p.play={target=p}
	return p
end

-- 1F53E counts seats, not teams. Renewing a versus match replaces
-- the expired clock without clearing either team's goals.
local start_period<const> = function(s,pads)
	local seats<const> = pads[0].side>=0 and pads[1].side>=0 and 2 or 1
	local duration<const> = seats*s.seconds_per_credit
	s.minutes,s.seconds,s.fraction=duration//60,duration%60,54
end

local new<const> = function(season)
	local s<const> = {goals={[0]=0,0},seconds_per_credit=season.seconds_per_credit,own_goal=false,
		flag=0,flag_fraction=65535,info={issue=0},powered=false,
		zoom=-1,last_zoom=-1,slide=0,caption=0,large=false,
		panels={[0]=panel('home_coach'),panel('away_coach')}}
	start_period(s,season.pads)
	return s
end

local flags<const> = function(s)
	local next<const> = s.flag_fraction+0x2492
	if next>=65536 then s.flag=(s.flag+2)%3 end
	s.flag_fraction=next&65535
end

-- 1E50C posts FF after the clock task. On the next turn 1F5DA tests
-- expiry before 1F5A2 grants time, even while the field is stopped.
local paid_entry<const> = 0xff
local clock<const> = function(s)
	if s.minutes==0 and s.seconds==0 then return end
	if s.fraction==paid_entry then
		local seconds<const> = s.seconds+s.seconds_per_credit
		s.minutes,s.seconds,s.fraction=s.minutes+seconds//60,seconds%60,54
		return
	end
	if s.fraction~=0 then s.fraction=s.fraction-1;return end
	s.fraction=54
	if s.seconds~=0 then s.seconds=s.seconds-1 else s.minutes=s.minutes-1;s.seconds=59 end
end

-- 17024 / 19338: the scoreboard and both personal counters are words.
-- Only a field goal also credits a footballer's individual record.
local credit<const> = function(score,side,scorer)
	score.side=side
	score.goals[side]=(score.goals[side]+1)&65535
	if scorer then
		scorer.goals=(scorer.goals+1)&65535
		scorer.total=(scorer.total+1)&65535
	end
end

-- 16e78..16fb6: team score follows the GOAL PLANE, individual credit
-- follows the last player to play the ball. A deflection need not agree.
local award<const> = function(match,tick)
	local s<const>,b<const> = match.score,match.ball
	local side<const> = b.x<0 and 0 or 1
	s.caption=0
	-- 16e42 latches a direct powered crossing; a keeper impact has
	-- already latched 411d4a before its task cleared both ball bits.
	if b.flags&ball_flags.power_mask~=0 then s.powered=true end
	s.own_goal=match.owner.side~=side
	local scorer
	if not s.own_goal then
		match.owner.goals=(match.owner.goals+1)&255
		-- 17024..17054: dribbling reads the actor controller; for a
		-- free ball use the controller latched by the releasing kick.
		if match.teams[side].count~=0 then
			if b.flags&ball_flags.held~=0 then scorer=match.owner.control else scorer=b.released_by end
		end
	end
	credit(s,side,scorer)
	b.flags=b.flags|0x880
	match.state_machines:dispatch('goal_scored',tick)
end

return {new=new,start_period=start_period,flags=flags,clock=clock,paid_entry=paid_entry,credit=credit,award=award}

local teams<const> = require('game/teams')
local sound<const> = require('game/sound')

-- A cabinet port, a team and a field record are three different identities.
-- +08 is the permanent member, +18 is the currently steered actor (d680).
local pad<const> = function(port)
	return {port=port,shift=port*8,side=-1,member=0,dye=0,total=0,stage=0,rank=1,
		goals=0,fouls=0,face=-1,face_step=0,face_wait=0,portrait=0}
end

local assign<const> = function(p,a)
	if p.actor then p.actor.control=nil;p.actor.command=63 end
	p.actor=a;a.control=p;a.last_port=p.port;p.rank=1
end

-- A compulsory restart or a loose possession can ask for one human on
-- this side. Never take a record away from the other joystick (d92a).
local claim<const> = function(m,a)
	local team<const> = m.teams[a.side]
	if a.control or team.count==0 then return end
	local p=team.first
	if team.count==2 then p=m.cup.pads[team.turn&1] end
	assign(p,a);team.turn=team.turn+1
end

local rebuild<const> = function(m,side)
	local team<const> = m.teams[side]
	local first,second
	for port=0,1 do
		local p<const> = m.cup.pads[port]
		if p.actor and p.side==side then
			if first then second=p else first=p end
		end
	end
	teams.tune(team,first,second,m.difficulty)
	for j=side*11+1,side*11+10 do
		local a<const> = m.players[j]
		a.walk=team.walk;a.dribble=team.dribble;a.challenge_skill=team.challenge
	end
	local k<const> = m.players[side*11+11]
	k.walk=team.keeper_walk;k.lag=first and m.difficulty>>2 or 12
	local reach<const> = math.max(0,15-team.catch)+32-m.difficulty
	k.arc_x=0x340+reach*8;k.arc_y=0x600+reach*4
	m.roster_revision=m.roster_revision+1
end

-- The PK referee can take the field record away while the cabinet still
-- remembers the selected side/member for a paid retry (194b4 / 1953e).
local detach<const> = function(m,p)
	local side<const> = p.side
	p.actor.control=nil;p.actor.command=63
	if p.captain.captain==p then p.captain.captain=nil;p.captain.kit=side end
	p.actor=nil;p.captain=nil;rebuild(m,side)
end
local leave<const> = function(m,p)
	if p.actor then detach(m,p) end
	p.side=-1;p.stage=0;p.total=0;p.fouls=0;p.goals=0
end

-- db5c / d6ac. Joining never reinitializes the match or the ball.
local attach<const> = function(m,p,side)
	local i=side*11+1
	while m.players[i].captain or m.players[i].sent_off do i=i+1 end
	local captain<const> = m.players[i]
	-- 1e6fc..1e736: the second copy of a member takes the unused colour
	-- strip, including when both copies play for different countries.
	if p.side<0 then
		local other<const> = m.cup.pads[1-p.port]
		p.dye=other.actor and other.member==p.member and 1-other.dye or 0
	end
	p.side=side;p.stage=0;p.captain=captain;p.face=-1;p.portrait=p.member
	captain.captain=p;captain.kit=side+0x1c+2*p.port
	-- d6de starts the controller search at the captain, not at slot zero.
	while m.players[i].control or m.players[i].sent_off do i=i+1 end
	assign(p,m.players[i])
	rebuild(m,side)
end

-- 1e4ea..1e69c: the in-field member and team picker is per vacant
-- station. The match continues behind the panel; both waits have timeouts.
local join<const> = function(m,pressed)
	for port=0,1 do
		local p<const> = m.cup.pads[port]
		if p.side>=0 then goto next_pad end
		local edge<const> = pressed>>p.shift
		if p.stage==0 then
			if edge&128~=0 and m.credits>0 then
				m.credits=m.credits-1;p.stage=1;p.member=0;p.wait=481;m.roster_revision=m.roster_revision+1
				-- 1e50c / 1f5a2: add the cabinet join-time bonus.
				m.score.fraction=54
				local seconds<const> = m.score.seconds+90
				m.score.minutes=m.score.minutes+seconds//60;m.score.seconds=seconds%60
			end
		elseif p.stage==1 then
			local previous<const> = p.member
			p.wait=p.wait-1
			if p.wait>0 and edge&5~=0 then p.member=(p.member+1)&7
			elseif p.wait>0 and edge&10~=0 then p.member=(p.member-1)&7
			elseif p.wait==0 or edge&48~=0 then
				p.stage=2;p.choice=port;p.wait=480;sound.play(0x2a)
			end
			if previous~=p.member then m.roster_revision=m.roster_revision+1 end
		elseif p.stage==2 then
			p.wait=p.wait-1
			if p.wait==0 then attach(m,p,p.choice)
			elseif edge&15~=0 then p.choice=1-p.choice
			elseif edge&48~=0 then p.stage=3;p.wait=30;sound.play(0x2a) end
		else
			p.wait=p.wait-1
			if p.wait==0 then attach(m,p,p.choice) end
		end
		::next_pad::
	end
end

return {pad=pad,assign=assign,claim=claim,attach=attach,detach=detach,leave=leave,join=join}

local pitch<const> = require('rules/pitch')
local committed<const> = require('game/relations').committed
local selection_heading<const>: *u16 = require('rules/field_input').selection_heading
local marker<const> = require('game/player_marker')
local portrait<const> = require('game/captain_portrait')
local field_level<const> = require('rules/tournament').field_level
local teams<const> = require('game/teams')

-- A cabinet port, a team and a field record are three different identities.
-- +08 is the permanent member, +18 is the currently steered actor (d680).
local pad<const> = function(port)
	local controller<const> = {port=port,shift=port*8,command=63,side=-1,points=0,member=0,dye=0,total=0,rank=1,
		goals=0,fouls=0,portrait=0,portrait_channel=port==0 and 'captain_1' or 'captain_2'}
	controller.portrait_play={target=controller}
	return controller
end

-- 1B844 / 1E794: units belong to a paid seat, not to the field actor.
-- A continue adds to the balance and renews the first purchase price.
local admit<const> = function(controller)
	controller.points=(controller.points+2)&65535
	controller.buy_in=3
end

local assign<const> = function(controller, footballer)
	local receiver<const> = controller.receiver
	if receiver and receiver~=footballer then
		receiver.control,receiver.command=nil,63
	end
	local previous<const> = controller.actor
	if previous then
		previous.control,previous.command=nil,63
		if not previous.is_goalkeeper then previous:reset_turn() end
		-- D778..D78C: both forced and automatic handoffs leave the
		-- former runner waiting. Only defensive support spends the delay.
		if footballer then previous.switch_wait=0x22 end
	end
	controller.actor,controller.receiver=footballer,nil
	marker.settle(controller)
	if not footballer then return end
	footballer.control, footballer.last_port = controller, controller.port
	footballer.primary_run = false
end

-- C230..C29E: the receiving runner samples the farthest teammate's
-- joystick now. The cabinet switches its actor on the next poll (D986).
local receive<const> = function(match,runner)
	local farthest,selected=0,nil
	for port=0,1 do
		local pad<const> = match.cup.pads[port]
		if pad.side==runner.side then
			local dx<const>,dy<const> = pad.actor.x-runner.x,pad.actor.y-runner.y
			local distance<const> = dx*dx+dy*dy
			if distance>=farthest then farthest,selected=distance,pad end
		end
	end
	if farthest==0 then return end
	selected.receiver=runner
	runner.control,runner.last_port,runner.command=selected,selected.port,selected.actor.command
end

-- A compulsory restart or a loose possession can ask for one human on
-- this side. Never take a record away from the other joystick (d92a).
local claim<const> = function(match,footballer)
	local team<const> = match.teams[footballer.side]
	if footballer.control or team.count==0 then return end
	local controller=team.first
	if team.count==2 then controller=match.cup.pads[team.turn&1] end
	assign(controller,footballer);team.turn=team.turn+1
end

local rebuild<const> = function(match,side,controller,sign)
	local team<const> = match.teams[side]
	local first,count=nil,0
	for port=0,1 do
		local pad<const> = match.cup.pads[port]
		if pad.actor and pad.side==side then
			if not first then first=pad end
			count=count+1
		end
	end
	team.first,team.count=first,count
	teams.adjust(match,side,controller.member,sign)
	if count==0 then teams.adjust(match,side,nil,1) end
	match.roster_revision=match.roster_revision+1
end

-- D8BC / D9FA -> DA38. The boost belongs to the current player, but
-- every expired order clears the formation of all ten teammates.
local end_order<const> = function(match,controller)
	controller.order,controller.duration,controller.curving=nil,0,false
	controller.left,controller.right,controller.leader=nil,nil,nil
	controller.actor.boost=0
	match.teams[controller.side].overrun=false
end

-- The personal scorecard or paid retry still needs the detached seat.
local detach<const> = function(match,controller)
	local side<const> = controller.side
	end_order(match,controller)
	assign(controller,nil)
	if controller.captain.captain==controller then controller.captain.captain=nil;controller.captain.kit=side end
	controller.captain=nil;rebuild(match,side,controller,-1)
end
-- 3CE8 / 194B4 / 19538. A drawn two-player shootout has no winner.
local retain_winner<const> = function(match,winner)
	for port=0,1 do
		local pad<const> = match.cup.pads[port]
		if pad.actor and pad.side~=winner then detach(match,pad) end
	end
end

local leave<const> = function(match,controller)
	if controller.actor then detach(match,controller) end
	controller.side=-1;controller.points=0;controller.total=0;controller.fouls=0;controller.goals=0
end

-- db5c / d6ac. Joining never reinitializes the match or the ball.
local attach<const> = function(match,controller,side,returning)
	local i=side*11+1
	while match.players[i].captain or match.players[i].sent_off do i=i+1 end
	local captain<const> = match.players[i]
	if controller.side<0 then
		admit(controller)
		-- D69A runs before the seat count increases. D8D4 already
		-- counted a returning seat, so D908 leaves the CPU row intact.
		if not returning and match.teams[side].count==0 then
			teams.adjust(match,side,nil,-1)
			match.difficulty=field_level(match.round,true)
		end
		-- D902 / DCF6: a late join replenishes both outfields before
		-- DB5C adds the new captain's bonus. Keep existing surpluses.
		for base=0,11,11 do
			for slot=1,10 do
				local player<const> = match.players[base+slot]
				player.stamina=math.max(player.stamina,teams.starting_stamina)
				if player.face=='exhausted' then player:reset_face() end
			end
		end
		-- 1e6fc..1e736: the second copy of a member takes the unused colour
		-- strip, including when both copies play for different countries.
		if not returning then
			local other<const> = match.cup.pads[1-controller.port]
			controller.dye=other.actor and other.member==controller.member and 1-other.dye or 0
		end
	end
	controller.side=side;controller.captain=captain
	controller.order,controller.duration,controller.curving=nil,0,false
	portrait.bind(match.timelines, controller)
	captain.captain=controller;captain.kit=side+0x1c+2*controller.port
	-- d6de starts the controller search at the captain, not at slot zero.
	while match.players[i].control or match.players[i].sent_off do i=i+1 end
	assign(controller,match.players[i])
	marker.sample(controller)
	rebuild(match,side,controller,1)
end

local solo_hold<const>, solo_auto_switch<const>, solo_advantage<const> = 0x330, 0x680, 0x100
local coop_hold<const>, coop_auto_switch<const>, coop_advantage<const> = 0x380, 0x900, 0x200
local deep_attack<const>, victim_reach<const>, stick_tolerance<const> = -pitch.penalty_front, 0x400, 40

-- d754..d7ae / d4ea..d5da. Inspect at most one ranked player per
-- port per turn. The captain and portrait do not follow the joystick.
local switch_player<const> = function(match, controller, stick)
	local current<const> = controller.actor
	-- D762 holds possession only after arrival. D85E keeps polling
	-- during the flight, even when the new player has caught the ball.
	if (current.has_ball and not controller.marker_flying) or match.teams[controller.side].outfield_count==0 then return end
	if controller.switch_polls>0 then controller.switch_polls=controller.switch_polls-1 end
	local side<const> = controller.side
	local team<const> = match.teams[side]
	local coop<const> = team.count == 2
	local candidate = match.owner
	-- D96E: bit 14 still belongs to the receiving run at this poll.
	if controller.receiver then
		candidate=controller.receiver
		team.turn=team.turn+1
	elseif candidate and candidate.has_ball and candidate.side == side and not candidate.control and not candidate.primary_run
		and (not coop or (controller.port + team.turn) & 1 == 0) then
		team.turn = team.turn + 1
	else
		-- D502: the first empty slot wraps directly to the first runner.
		local order<const> = match.ranks[side]
		local rank = controller.rank
		candidate = order[rank]
		if not candidate then
			rank, candidate = 1, order[1]
			if not candidate then return end -- before the opening ball publication
		end
		-- D516/D5DE: a field task is negative even when the candidate
		-- is the current taker. Continue down the ranks during recovery.
		local part<const> = candidate.celebration
		-- 1751E and 1780A keep the runner unavailable until 9DC0 at the mark.
		if candidate.place==1 or candidate.place==2 or candidate.assignment or candidate.primary_run
			or committed(candidate) or candidate.sent_off
			or (part and (part.role or part.director.active_frame_work))
			or (candidate.control and candidate ~= current) then
			controller.rank = (rank & 3) + 1
			return
		end
		-- D53E / D606: a declined switch restarts at the nearest player
		-- only on the pitch. Beyond either line keep looking next turn.
		if math.abs(current.x) > pitch.goal_line or ((current.y-pitch.touchline)&65535) > pitch.playing_width then
			controller.rank = (rank & 3) + 1
		else
			controller.rank = 1
		end
		if candidate == current then return end
		-- D5AA / D64E: SUB.W wraps when a later runner is farther away.
		local forward<const> = side == 0 and candidate.x or -candidate.x
		if coop then
			-- d5dc..d67c: a second joystick narrows the visible switch window.
			if (candidate.screen_y & 65535) >= 200 or ((candidate.screen_x + 192) & 65535) >= 384
				or current.distance < coop_hold then return end
			if current.distance < coop_auto_switch and (((current.distance - candidate.distance) & 65535) < coop_advantage
				or forward <= deep_attack and match.owner.side == side) then return end
		else
			-- 11110 gives the keeper distance FFFF, not an exemption
			-- from D590's restriction on switching deep in attack.
			if not current.is_goalkeeper and current.duel.current_id == 'victim' then
				if candidate.distance >= victim_reach then return end
			-- D590 checks the last kicker, not the ball's team bit. Only
			-- solo play holds the stick while an opponent finishes the kick.
			elseif current.distance < solo_hold or (forward <= deep_attack and
				(match.owner.side == side or match.owner:has_tag('playing_ball'))) then
				return
			elseif current.distance >= solo_auto_switch then
				if ((current.distance - candidate.distance) & 65535) < solo_advantage then return end
			else
				local heading<const> = selection_heading[stick]
				if heading == 65535 then return end
				if ((heading - candidate.bearing + stick_tolerance) & 255) > 2 * stick_tolerance then
					controller.rank = (rank & 3) + 1
					return
				end
			end
		end
	end
	-- 9d9e..9dc4: on taking the stick from the CPU, start from the
	-- pose, not the sub-octant heading of the previous formation run.
	if not candidate.control then candidate.target=candidate.facing end
	local travel<const> = controller.switch_polls==0
	assign(controller, candidate)
	if travel then marker.transfer(controller,current) end
	candidate.boost, candidate.pursuing = 0, false
	candidate.state_machines:dispatch('leave_position')
end

-- D72A copies both samples from the port. A held button cannot
-- become another press just because control changed runners.
local steer<const> = function(match, keys, allow_switch)
	for port = 0, 1 do
		local controller<const> = match.cup.pads[port]
		if controller.actor then
			local command<const> = (~(keys >> controller.shift)) & 63
			if allow_switch then switch_player(match, controller, command & 15) end
			local player<const> = controller.actor
			player.last_command, player.command = controller.command, command
			controller.command = command
			marker.sample(controller)
		end
	end
end

return {receive=receive,pad=pad,admit=admit,end_order=end_order,assign=assign,claim=claim,attach=attach,detach=detach,retain_winner=retain_winner,leave=leave,steer=steer}

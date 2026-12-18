local opening<const> = require('content/match_opening')
local end_order<const> = require('game/controls').end_order
local menu<const> = require('rules/special_menu')
local flags<const> = require('rules/ball_flags')
local kick<const> = require('game/kick')
local special<const> = require('game/special_shot')

-- D989: active-low UDLR. D9B2 excludes the neutral nibble.
rodata curve: u8[] = {28,34,64,96,234,160,96,128,0,224,32,0,0,192,64}

-- 302A4 / 30304: finish replacing the left flank before examining
-- the right. Only retention checks human control; the descending
-- search excludes the leader, not the other joystick (302DA/3033A).
local assign_guard<const> = function(match,pad,leader,guard,flank)
	if guard then
		if pad.leader==leader and guard~=leader and not guard.sent_off and not guard.control then
			return guard
		end
		guard.escort=nil
	end
	for i=10,1,-1 do
		local player<const> = match.players[11*leader.side+i]
		if player~=leader and not player.sent_off and not player.escort then
			player.escort,player.in_position,player.flank=pad,false,flank
			player.primary_run=true -- 302E8 / 30348: exclude from joystick transfer
			return player
		end
	end
end

local guards<const> = function(match,pad,leader)
	if leader.has_ball then
		pad.left=assign_guard(match,pad,leader,pad.left,28)
		pad.right=assign_guard(match,pad,leader,pad.right,-28)
	end
	pad.leader=leader
	local delta<const> = ((leader.target-leader.guard_heading+128)&255)-128
	local step<const> = delta>0 and math.min(6,(delta >>> 3)+1) or math.max(-6,delta >>> 3)
	leader.guard_heading=(leader.guard_heading+step)&255
end

local advance<const> = function(match,pad,keys,live)
	local ball<const> = match.ball
	if pad.curving then
		if ball.flags&flags.held~=0 or ball.speed==0 then pad.curving,pad.order=false,nil
		elseif keys&15~=0 then
			-- D9C0: a borrow selects a signed word comparison against -128.
			-- Steering retains the full word; only 2038 indexes by byte.
			local delta<const> = curve[(~keys)&15]-ball.heading
			if delta~=0 then
				local turn<const> = (delta>0 and delta<128 or delta>=-32768 and delta< -128) and 2 or -2
				ball.heading=(ball.heading+turn)&65535
			end
		end
	end
	if pad.duration>0 and live then
		pad.duration=pad.duration-1
		if pad.duration==0 then end_order(match,pad) end
	end
	if pad.order==menu.guard and pad.duration>0 and live and not pad.actor.is_goalkeeper then
		guards(match,pad,pad.actor)
	elseif pad.leader then pad.left,pad.right,pad.leader=nil,nil,nil end
end

-- 2d8f2: the board is offered during breaks, not during open play.
-- Both stations share one countdown. The taker owns the restart clock.
local poll<const> = function(match,keys,pressed,changed)
	local enabled<const> = match.cup.special_menu
	local selecting,window=false,false
	if enabled then
		-- 2D4C4..2D560: scan paid seats backwards before menu input.
		-- The cabinet suspends purchases while the teams line up.
		local active<const> = match.tick>=0 and (match.tick<opening.lineup_tick or match.tick>=opening.order_tick)
		if active and pressed&0x8080~=0 then
			for port=1,0,-1 do
				local pad<const> = match.cup.pads[port]
				if pad.actor and pressed&(128<<pad.shift)~=0 and match.credits>0 and pad.points<65535 then
					match.credits=match.credits-1
					pad.points=math.min(65535,pad.points+pad.buy_in)
					pad.buy_in=4
					match.stations[port]:emit('units_bought')
				end
			end
		end
		-- 2D69E–2D71E: the BUY-IN / UNITS clock runs only while the
		-- bottom strip is visible, independently of the choice timer.
		local score<const> = match.score
		local coach<const> = score.panels[0].frame~=-1 or score.panels[1].frame~=-1
		match.order_strip=not coach
			and (score.minutes>0 or score.seconds>1 or score.seconds==1 and score.fraction>0)
		if active and match.order_strip then match.order_label_tick=(match.order_label_tick+1)%120 end
		-- 2D92E: the interruption admits C even outside the taker's input
		-- loop. A committed delivery continues and cancels any open choice.
		match.order_prompt=false
		window=match:has_tag('keeper_service')
			or (match:has_tag('boundary_restart') and not match:has_tag('await_restart_call')
				and not match:has_tag('pitch_invasion'))
			or (match.owner and match.owner:has_tag('free_kick_delivery'))
		if match.order_time>0 then
			if not coach and (window or match:has_tag('await_kickoff')) then match.order_time=match.order_time-1
			else match.order_time=0 end
		end
	end
	for port=0,1 do
		local pad<const> = match.cup.pads[port]
		if pad.actor then
			local button<const> = 1<<(16+port)
			pad.special_pressed=pressed&button~=0
			pad.special_held=keys&button~=0
			if enabled then
				local station<const> = match.stations[port]
				station:order(window,changed & (button | (3<<pad.shift)) ~= 0)
				if station:has_tag('choosing_order') then selecting=true end
				if pad.order then advance(match,pad,keys>>pad.shift,match:has_tag('live_play')) end
			end
		end
	end
	if enabled and not selecting and match.order_time>0 then match.order_time=0 end
	return selecting
end

local activate<const> = function(match,player,tick,stick)
	local pad<const> = player.control
	local choice<const> = pad.order
	if not match.cup.special_menu and pad.special_pressed then
		-- 9E34: even a press that cannot start a burst bypasses decay.
		if stick~=15 and player.stamina>0 then
			player:spend_stamina(2)
			if player.boost==0 then player:emit(player.side==0 and 'dash_home' or 'dash_away') end
			if (player.boost&65535)<15 then player.boost=player.boost+7
			else match.field_effects:spray(player.x,player.y,player.facing) end
		end
		return
	end
	if not choice or not pad.special_held then
		if player.boost~=0 then player.boost=player.boost-1 end
		return
	end
	if choice<=menu.guard then
		if pad.duration==0 then
			pad.duration=1800
			pad.points=pad.points-menu.cost[choice]
			if choice==menu.overrun then match.teams[player.side].overrun=true
			elseif choice==menu.guard then player.guard_heading=player.target
			elseif choice==menu.dash then player:emit(player.side==0 and 'dash_home' or 'dash_away') end
		end
		if choice==menu.dash then
			if stick~=15 then match.field_effects:spray(player.x,player.y,player.facing) end
			if stick~=15 and pad.special_pressed then
				if (player.boost&65535)<17 then player.boost=player.boost+7 end
			else player.boost=math.max(10,player.boost-1) end
		elseif choice==menu.slide and pad.special_pressed and not player.has_ball then
			player.state_machines:dispatch('slide',true)
			return true
		end
	elseif player.has_ball and pad.special_pressed then
		if choice==menu.banana then
			pad.curving=true
			kick.shoot(match,player,kick.aim(player,tick),false)
		else
			kick.pass(match,player,player.x,player.y,35,0x1500)
			player.state_machines:dispatch('pass_follow')
			if match:has_tag('shot_cutaway') then return true end -- D404: automatic captain shot
		end
		-- D3EC / D45A: the original seat and selection survive a handoff.
		player.order_pad,player.kick_order=pad,choice
		return true
	end
end

-- D400 / D462: resume only after the follow-through. The landing rank
-- comes from the pass, but eligibility and the clock are sampled now.
local finish_kick<const> = function(player)
	local pad<const>,choice<const> = player.order_pad,player.kick_order
	if choice~=menu.banana then
		local match<const> = player.scene.members.match
		local variant<const> = choice==menu.hyper and 2 or (match.field_clock+match.tick)&1
		if not special.receive(match,player,variant,true) then return end
		pad.order=nil
	end
	pad.points=pad.points-menu.cost[choice]
end

return {poll=poll,activate=activate,finish_kick=finish_kick}

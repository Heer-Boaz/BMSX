local menu<const> = require('rules/special_menu')
local flags<const> = require('rules/ball_flags')
local kick<const> = require('game/kick')
local special<const> = require('game/special_shot')

-- D989: active-low UDLR. D9B2 excludes the neutral nibble.
rodata curve: u8[] = {28,34,64,96,234,160,96,128,0,224,32,0,0,192,64}

-- 30280: reserve the last two available field slots, not the two
-- nearest players. A new ball carrier changes the point of reference.
local guards<const> = function(match,pad,leader)
	if pad.leader~=leader then
		if pad.left then pad.left.escort=nil end
		if pad.right then pad.right.escort=nil end
		pad.left,pad.right,pad.leader=nil,nil,leader
		if leader then leader.guard_heading=leader.target end
	end
	if not leader then return end
	local delta<const> = ((leader.target-leader.guard_heading+128)&255)-128
	local step<const> = delta>0 and math.min(6,delta//8+1) or math.max(-6,delta//8)
	leader.guard_heading=(leader.guard_heading+step)&255
	if pad.left and (pad.left.sent_off or pad.left.control) then pad.left.escort=nil;pad.left=nil end
	if pad.right and (pad.right.sent_off or pad.right.control) then pad.right.escort=nil;pad.right=nil end
	if pad.left and pad.right then return end
	for i=10,1,-1 do
		local player<const> = match.players[11*leader.side+i]
		if not player.sent_off and not player.control and not player.escort then
			player.escort,player.in_position=leader,false
			if not pad.left then pad.left=player;player.flank=28
			else pad.right=player;player.flank=-28 end
			if pad.left and pad.right then break end
		end
	end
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
		if pad.duration==0 then
			if pad.order==menu.overrun then match.teams[pad.side].overrun=false end
			pad.actor.boost=0
			pad.order=nil
		end
	end
	if pad.order==menu.guard and pad.duration>0 and live and pad.actor.has_ball and not pad.actor.is_goalkeeper then
		guards(match,pad,pad.actor)
	elseif pad.leader then guards(match,pad,nil) end
end

-- 2d8f2: the board is offered during breaks, not during open play.
-- Both stations share one countdown. A menu holds the restart.
local poll<const> = function(match,keys,pressed,changed)
	local enabled<const> = match.cup.special_menu
	local selecting=false
	if enabled then
		match.order_window=match.tick>=0 and not match.shootout and not match:has_tag('pitch_invasion') and
			(match:has_tag('keeper_service') or match:has_tag('boundary_restart'))
		if match.order_time>0 then match.order_time=match.order_time-1 end
	end
	for port=0,1 do
		local pad<const> = match.cup.pads[port]
		if pad.actor then
			local button<const> = 1<<(16+port)
			pad.special_pressed=pressed&button~=0
			pad.special_held=keys&button~=0
			if enabled then
				local station<const> = match.stations[port]
				station:order(pressed>>pad.shift,changed & (button | (3<<pad.shift)) ~= 0)
				if station:has_tag('choosing_order') then selecting=true end
				if pad.order then advance(match,pad,keys>>pad.shift,match:has_tag('live_play')) end
			end
		end
	end
	if enabled and not selecting then match.order_time=0 end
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
			if player.boost<15 then player.boost=player.boost+7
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
			elseif choice==menu.dash then player:emit(player.side==0 and 'dash_home' or 'dash_away') end
		end
		if choice==menu.dash then
			if stick~=15 then match.field_effects:spray(player.x,player.y,player.facing) end
			if stick~=15 and pad.special_pressed then
				if player.boost<17 then player.boost=player.boost+7 end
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
			if match.special or not special.receive(match,player,choice==menu.hyper and 2 or tick&1,true) then return true end
			pad.order=nil
		end
		pad.points=pad.points-menu.cost[choice]
		return true
	end
end

return {poll=poll,activate=activate}

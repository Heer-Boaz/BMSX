local ball_flags<const> = require('rules/ball_flags')
local sound<const> = require('game/sound')
local cues<const> = require('audio/field_cues')
local keeper_effects<const> = require('actors/goalkeeper/states').effects

-- An accepted contact changes possession during the ball turn. It does
-- not stop the flight: the keeper catches up to it on his next field turn.
local take_contact<const> = function(footballer,match)
	local ball<const> = match.ball
	local was_held<const> = ball.flags&ball_flags.held~=0
	match.history=((match.history<<1)|footballer.side)&65535
	footballer.new_turn=true
	if match.owner then match.owner.has_ball=false end
	match.owner=footballer
	footballer.has_ball=true
	ball.released_by=nil
	ball.flags=(ball.flags&(was_held and 0x27fe or 0x07fe))|ball_flags.held|(footballer.side<<14)|footballer.side
	if footballer.is_goalkeeper then
		match.flow:transition_to('/keeper_possession')
		return
	end
	if not was_held then
		if ball.speed~=0 then
			-- 7BCE: the receiver samples the buttons on his next field turn.
			footballer.state_machines:dispatch('receive_ball')
			sound.play(cues.first_touch)
		end
		ball.heading,ball.vz=footballer.facing,0
	end
	ball.radius,ball.inner=0xe0,0x58
end

-- Powered shots bypass outfield players. The right and bottom edges are
-- exclusive, unlike the ordinary ball contact box.
local resolve_power_contact<const> = function(match)
	local ball<const> = match.ball
	local keeper<const> = match.teams[1-(ball.flags&1)].goalkeeper
	if ((ball.x//65536-keeper.x+40)&65535)<80 and ((ball.y//65536-keeper.y+32)&65535)<64
		and ((ball.z//65536-keeper.z)&65535)<0x1c0 then
		return keeper.actioneffects:trigger(keeper_effects.power_contact)
	end
	return false
end

-- Only opponents can challenge a dribbler. For a loose ball every slot
-- competes, in order, until someone accepts the contact.
local resolve_contacts<const> = function(match)
	local ball<const> = match.ball
	local first,last=1,22
	local half_width,half_depth=0x68,0x58
	if ball.flags&ball_flags.held~=0 then
		if match.owner.side==0 then first=12 else last=11 end
		half_width,half_depth=40,32
	elseif ball.speed>40 then half_width,half_depth=64,48 end
	local x<const>,y<const>,z<const> = ball.x//65536,ball.y//65536,ball.z//65536
	local actors<const>,width<const>,height<const> = match.players,2*half_width+1,2*half_depth+1
	for index=first,last do
		local player<const> = actors[index]
		if ((x-player.x+half_width)&65535)<width and ((y-player.y+half_depth)&65535)<height
			and ((z-player.z)&65535)<0x1c0 and not player.sent_off and (player~=match.owner or ball.flags&0x1000==0) then
			if player.is_goalkeeper then
				if player.actioneffects:trigger(keeper_effects.pickup,match) then return end
			-- 8216: B302 excludes a second touch only after a successful header.
			elseif not player.assignment and ((player.action==0 and not player.duel.active_frame_work)
				or (not player.headed and player:has_tag('contest_header'))) then
				take_contact(player,match)
				break
			end
		end
	end
	if ball.flags&0x8800==ball_flags.held then ball:follow_boot(match.owner) end
end

-- 8578 differs from a contact: do not normalize the low ball flags.
local claim<const> = function(match,footballer)
	local ball<const>,old<const> = match.ball,match.owner
	local changed<const> = ball.flags&ball_flags.held~=0 and old~=footballer
	if changed then old.has_ball=false end
	match.history=((match.history<<1)|(changed and 1 or 0))&65535
	ball.flags=(ball.flags&0x37fe)|ball_flags.held|(footballer.side<<14)|footballer.side
	match.owner=footballer;footballer.has_ball=true
end

-- 12002: a caught shot and a restart both attach the ball but publish
-- different history bits. A caught shot starts keeper possession immediately.
local catch_save<const> = function(match,goalkeeper)
	local ball<const> = match.ball
	if match.owner then match.owner.has_ball=false end
	match.history=(match.history<<1)&65535;match.owner=goalkeeper;goalkeeper.has_ball=true;match.flow:transition_to('/keeper_possession');ball.parked=true
	ball.flags=(ball.flags&0x37fe)|ball_flags.held|(goalkeeper.side<<14)|goalkeeper.side
end
return {
	take_contact=take_contact,
	resolve_contacts=resolve_contacts,resolve_power_contact=resolve_power_contact,
	claim_for_restart=claim,catch_save=catch_save,
}

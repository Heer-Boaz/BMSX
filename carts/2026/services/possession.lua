local ball_flags<const> = require('rules/ball_flags')
local reaction<const> = require('actors/footballer/hit_reactions')
local contact<const> = require('rules/contact')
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
	if was_held then
		-- 7C2A / C646: dispossession knocks the carrier down in place.
		-- The new owner already has the ball when the victim reacts.
		reaction.hit(match.owner,footballer,contact.keep_facing|contact.knockdown)
	end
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
	ball.contact_delay=0 -- 7A90: a powered flight cancels pass protection before testing the box.
	local keeper<const> = match.teams[1-(ball.flags&1)].goalkeeper
	if ((ball.x//65536-keeper.x+40)&65535)<80 and ((ball.y//65536-keeper.y+32)&65535)<64
		and ((ball.z//65536-keeper.z)&65535)<0x1c0 then
		return keeper.actioneffects:trigger(keeper_effects.power_contact)
	end
	return false
end

-- 81EA: in slot order, stop at the first accepted contact.
local scan<const> = function(match,first,last,half_width,half_depth)
	local ball<const> = match.ball
	local x<const>,y<const>,z<const> = ball.x//65536,ball.y//65536,ball.z//65536
	local actors<const>,width<const>,height<const> = match.players,2*half_width+1,2*half_depth+1
	for index=first,last do
		local player<const> = actors[index]
		if ((x-player.x+half_width)&65535)<width and ((y-player.y+half_depth)&65535)<height
			and ((z-player.z)&65535)<0x1c0 and not player.sent_off and (player~=match.owner or ball.flags&0x1000==0) then
			if player.is_goalkeeper then
				if player.actioneffects:trigger(keeper_effects.pickup,match) then return end
			-- 8210: ordinary challenges leave the field record positive.
			-- 8216 excludes a second touch through the entire kick,
			-- including moving poses that don't use a ground sprite.
			elseif not player.assignment and not player:has_tag('playing_ball')
				and (not player.duel.active_frame_work or player:has_tag('contest_ball')) then
				take_contact(player,match)
				break
			end
		end
	end
end

-- 7ADE..7C82: even a fresh receipt is contestable before the first
-- dribble step. Only the opposing side gets that one close-range check.
local resolve_contacts<const> = function(match)
	local ball<const> = match.ball
	-- 7AD0: while the pass is protected, neither side can take it.
	-- The landing countdown starts on the first contestable turn.
	if ball.contact_delay>0 then
		ball.contact_delay=ball.contact_delay-1
		if ball.contact_delay>0 then return end
	end
	if ball.flags&ball_flags.held==0 then
		if ball.flags&0x2000~=0 and not match:has_tag('keeper_service') then ball.land_ticks=ball.land_ticks-1 end
		if ball.speed>40 then scan(match,1,22,64,48)
		else scan(match,1,22,0x68,0x58) end
		if ball.flags&ball_flags.held==0 then return end
	end
	if match.owner.is_goalkeeper then return end
	local first<const> = (1-match.owner.side)*11+1
	scan(match,first,first+10,40,32)
	if not match.owner.is_goalkeeper and ball.flags&ball_flags.stopped==0 then ball:follow_boot(match.owner) end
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
	claim=claim,catch_save=catch_save,
}

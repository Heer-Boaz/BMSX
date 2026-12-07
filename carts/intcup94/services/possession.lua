local ball_flags<const> = require('rules/ball_flags')
local ball_physics<const> = require('game/ball')
local sound<const> = require('game/sound')
local cues<const> = require('audio/field_cues')
local match_phase<const> = require('rules/match_phase')

-- 81ea: unsigned word boxes, in slot order. First the opposition if the
-- ball is held; for a loose ball, team one then team two as at 7aee.
local find_contact<const> = function(match,first,count)
	local ball<const> = match.ball
	local half_width,half_depth=0x68,0x58
	if ball.flags&ball_flags.held~=0 then half_width,half_depth=40,32
	elseif ball.speed>40 then half_width,half_depth=64,48 end
	local x<const>,y<const>,z<const> = ball.x//65536,ball.y//65536,ball.z//65536
	local actors<const>,width<const>,height<const> = match.players,2*half_width+1,2*half_depth+1
	for index=first,first+count-1 do
		local footballer<const> = actors[index]
		if ((x-footballer.x+half_width)&65535)<width and ((y-footballer.y+half_depth)&65535)<height and ((z-footballer.z)&65535)<0x1c0 then
			-- 8210 checks the busy bit only of possible contacts. A
			-- keeper already committed to the jump/parry is unavailable.
			local can_take_ball<const> = footballer.action==0 or (footballer.is_goalkeeper and not footballer:committed_to_save())
			if can_take_ball and not footballer.sent_off and not footballer.duel and not footballer.reaction and not footballer.set_task and not footballer.parry
				and (footballer~=match.owner or ball.flags&0x1000==0) then return footballer end
		end
	end
end

local possession<const> = function(match)
	local ball<const> = match.ball
	local footballer
	if ball.flags&ball_flags.held==0 then footballer=find_contact(match,1,22)
	elseif match.owner.side==0 then footballer=find_contact(match,12,11)
	else footballer=find_contact(match,1,11) end
	if footballer then
		local was_held<const> = (ball.flags&ball_flags.held)~=0
		match.history=((match.history<<1)|footballer.side)&65535;footballer.new_turn=true
		if match.owner then match.owner.has_ball=false end
		match.owner=footballer;footballer.has_ball=true;ball.released_by=nil
		ball.flags=(ball.flags&(was_held and 0x27fe or 0x07fe))|ball_flags.held|(footballer.side<<14)|footballer.side
		if footballer.is_goalkeeper then
			-- 7b90: this is issued by the BALL, after the keeper's
			-- turn. Finish this flight step; 1217e parks it next tick.
			footballer:receive_ball(match)
			return
		end
		if not was_held then
			if ball.speed~=0 then sound.play(cues.first_touch) end -- 7bce..7bf0
			ball.heading,ball.vz=footballer.facing,0
		end
		ball.radius,ball.inner=0xe0,0x58
	end
	if ball.flags&0x8800==ball_flags.held then ball_physics.foot(ball,match.owner) end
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
	match.history=(match.history<<1)&65535;match.owner=goalkeeper;goalkeeper.has_ball=true;match.phase=match_phase.keeper_possession;ball.parked=true
	ball.flags=(ball.flags&0x37fe)|ball_flags.held|(goalkeeper.side<<14)|goalkeeper.side
end
return {resolve_contacts=possession,claim_for_restart=claim,catch_save=catch_save}

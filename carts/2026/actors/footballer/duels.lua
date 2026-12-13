local field_kit<const> = require('content/footballer_poses')
local timing<const> = require('content/action_timing')
local contact<const> = require('rules/contact')
local cues<const> = require('audio/field_cues')
local geo<const> = require('game/geometry')
local relations<const> = require('game/relations')
local poses<const> = require('actors/footballer/pose')
local hit<const> = require('actors/footballer/hit_reactions').hit
local standing_throw<const> = require('actors/footballer/standing_throw')
local grapple<const> = require('actors/footballer/grappling')
local sound<const> = require('game/sound')
local s16<const> = require('game/words').signed16
local moves<const> = require('content/contact_poses')
local wait<const> = coroutine.yield

-- 7622/76ca: first positive opponent record in the offset hit box.
-- Unlike 7692 (a slide) a victim does not have to be carrying the ball.
local probe<const> = function(match,challenger,reach,effect)
	local dx<const>,dy<const> = geo.vector(challenger.facing,reach)
	local x<const>,y<const> = challenger.x+dx//0x20000,challenger.y+dy//0x20000
	local opponent<const> = relations.opponent_at(match,challenger,x,y)
	if not opponent then return false end
	hit(opponent,challenger,effect)
	if effect==contact.knockdown then opponent.facing=challenger.facing;opponent.target=challenger.facing end -- b42e reverses 765c
	return true
end

-- ca84 / cb0c / ca18 use the same vertical step and DBRA pose timing.
-- Only ca18 advances X before testing for landing and probes behind the boot.
local leap<const> = function(match,challenger,flight,heading,side_kick,directional)
	local index=1
	local dx,dy
	if side_kick then dx=challenger.facing==0 and 20 or -20;dy=0
	else dx,dy=geo.vector(heading,48);dx,dy=dx//0x20000,dy//0x20000 end
	local height,vertical_speed=0,32
	while true do
		local pose<const> = flight[index]
		local elapsed=0
		repeat
			height=height+vertical_speed
			if side_kick then challenger.x=s16(challenger.x+dx) end
			if height<0 then
				sound.play(cues.body_lands);challenger.draw_z=0;challenger.shadowless=false;challenger.kick_graphic=0;challenger.duel=nil;return
			end
			vertical_speed=vertical_speed-3
			if side_kick then
				-- b6ae is MOVEQ #$80 (-128), not MOVE.W #$0080.
				if probe(match,challenger,-128,contact.knock_back) then sound.play(cues.grapple_impact) end
			else
				challenger.x=s16(challenger.x+dx);challenger.y=s16(challenger.y+dy);probe(match,challenger,64,contact.knockdown)
			end
			challenger.draw_z=height;challenger.shadowless=not pose.shadow
			challenger.kick_graphic=pose.pose+(directional and (((challenger.facing+16)&255)>>5) or 0)
			wait()
			elapsed=elapsed+1
		until elapsed==pose.ticks -- untimed final pose ends at ground contact above
		index=index+1
	end
end

-- a3ae..a3da: direction relative to the mark selects a fixed composite
-- strip (b3ec) or eight directional composites (b454). Neither calls 2071a.
local close_a<const> = function(match,challenger,x,y)
	local opponent<const>,heading<const> = challenger.mark,challenger.target
	local relative_heading<const> = (geo.polar(x-opponent.x,y-opponent.y)-opponent.facing+16)&0xe0
	local flight=moves.leap_directional
	if relative_heading==128 then challenger.facing=(heading+64)&128;challenger.target=challenger.facing;flight=challenger.facing==0 and moves.leap_east or moves.leap_west end
	challenger.pursuing=false;challenger.duel=coroutine.wrap(leap);challenger.duel(match,challenger,flight,heading,false,relative_heading~=128)
end

local try_duel<const> = function(match,challenger,x,y,nibble)
	for i=1,10 do relations.scan(match,challenger,x,y) end -- bece publishes all ten before selecting a technique
	local mark_distance<const>,opponent<const> = challenger.mark_dist,challenger.mark
	if mark_distance<0x9000 then
		if standing_throw.try_start(challenger,x) then return true end -- b490 falls through to bb24 on refusal
	elseif mark_distance<0xc4000 and nibble~=14 and nibble~=13 then
		local relative_heading<const> = (geo.polar(x-opponent.x,y-opponent.y)-opponent.facing+16)&0xe0
		if nibble~=15 and relative_heading==128 then
			grapple.start_lunge(match,challenger);return true
		elseif nibble~=15 then
			challenger.facing=(challenger.target+64)&128;challenger.target=challenger.facing;challenger.pursuing=false
			challenger.duel=coroutine.wrap(leap);challenger.duel(match,challenger,challenger.facing==0 and moves.side_kick_east or moves.side_kick_west,challenger.facing,true,false);return true
		end
		-- Other mid-range holds have their own attack/victim programs.
		-- Only the neutral path at a474/a480 rejoins the standing strike.
		if relative_heading~=0 or (challenger.captain and
			(match.teams[challenger.side].duel_level>=8 or (match.tick+match.field_clock)&1~=0)) then return false end
	end
	-- bb24 is a committed four-pose strike even when nobody is in reach.
	challenger.facing=(challenger.target+64)&128;challenger.target=challenger.facing;challenger.pursuing=false
	if probe(match,challenger,256,contact.knock_back) then sound.play(cues.strike_connects) end
	poses.start(challenger,field_kit.standing_strike+(challenger.facing>>5),timing.standing_strike,1)
	return true
end
return {try_duel=try_duel,close_range_strike=close_a}

local contact<const> = require('rules/contact')
local cues<const> = require('audio/field_cues')
local geo<const> = require('game/geometry')
local relations<const> = require('game/relations')
local poses<const> = require('game/poses')
local hit<const> = require('actors/footballer/hit_reactions').hit
local grapple<const> = require('actors/footballer/grappling')
local sound<const> = require('game/sound')
local s16<const> = require('game/words').signed16
local moves<const>: *u16 = poses.program+516 -- b43c, b448, b488, b6c2, b6d6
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
local leap<const> = function(match,challenger,pc,h)
	local side_kick<const> = pc>=16
	local directional<const> = pc==12
	local dx,dy
	if side_kick then dx=challenger.facing==0 and 20 or -20;dy=0
	else dx,dy=geo.vector(h,48);dx,dy=dx//0x20000,dy//0x20000 end
	local z,vz=0,32
	while true do
		local raw<const> = moves[pc+1]
		for i=0,moves[pc] do
			z=z+vz
			if side_kick then challenger.x=s16(challenger.x+dx) end
			if z<0 then
				sound.play(cues.body_lands);challenger.draw_z=0;challenger.shadowless=false;challenger.kick_graphic=0;challenger.duel=nil;return
			end
			vz=vz-3
			if side_kick then
				-- b6ae is MOVEQ #$80 (-128), not MOVE.W #$0080.
				if probe(match,challenger,-128,contact.knock_back) then sound.play(cues.grapple_impact) end
			else
				challenger.x=s16(challenger.x+dx);challenger.y=s16(challenger.y+dy);probe(match,challenger,64,contact.knockdown)
			end
			challenger.draw_z=z;challenger.shadowless=raw&0xc000==0
			challenger.kick_graphic=(raw&0x3fff)+(directional and (((challenger.facing+16)&255)>>5) or 0)
			wait()
		end
		pc=pc+2
	end
end

-- a3ae..a3da: direction relative to the mark selects a fixed composite
-- strip (b3ec) or eight directional composites (b454). Neither calls 2071a.
local close_a<const> = function(match,challenger,x,y)
	local opponent<const>,h<const> = challenger.mark,challenger.target
	local diff<const> = (geo.polar(x-opponent.x,y-opponent.y)-opponent.facing+16)&0xe0
	local pc=12
	if diff==128 then challenger.facing=(h+64)&128;challenger.target=challenger.facing;pc=challenger.facing==0 and 6 or 0 end
	challenger.pursuing=false;challenger.duel=coroutine.wrap(leap);challenger.duel(match,challenger,pc,h)
end

local try_duel<const> = function(match,challenger,x,y,nibble)
	for i=1,10 do relations.scan(match,challenger,x,y) end -- bece publishes all ten before selecting a technique
	local d<const>,opponent<const> = challenger.mark_dist,challenger.mark
	if d<0x9000 then
		if grapple.try_standing_throw(match,challenger,x) then return true end -- b490 falls through to bb24 on refusal
	elseif d<0xc4000 and nibble~=14 and nibble~=13 then
		local diff<const> = (geo.polar(x-opponent.x,y-opponent.y)-opponent.facing+16)&0xe0
		if nibble~=15 and diff==128 then
			grapple.start_lunge(match,challenger);return true
		elseif nibble~=15 then
			challenger.facing=(challenger.target+64)&128;challenger.target=challenger.facing;challenger.pursuing=false
			challenger.duel=coroutine.wrap(leap);challenger.duel(match,challenger,challenger.facing==0 and 16 or 26,challenger.facing);return true
		end
		-- Other mid-range holds have their own attack/victim programs.
		-- Only the neutral path at a474/a480 rejoins the standing strike.
		if diff~=0 or (challenger.captain and
			(match.teams[challenger.side].duel_level>=8 or (match.tick+match.field_clock)&1~=0)) then return false end
	end
	-- bb24 is a committed four-pose strike even when nobody is in reach.
	challenger.facing=(challenger.target+64)&128;challenger.target=challenger.facing;challenger.pursuing=false
	if probe(match,challenger,256,contact.knock_back) then sound.play(cues.strike_connects) end
	poses.start(challenger,0x2a9+(challenger.facing>>5),253,1)
	return true
end
return {try_duel=try_duel,close_range_strike=close_a}

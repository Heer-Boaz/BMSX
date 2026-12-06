local geo<const> = require('game/geometry')
local relations<const> = require('game/relations')
local poses<const> = require('game/poses')
local hit<const> = require('game/reaction').hit
local grapple<const> = require('game/grapple')
local sound<const> = require('game/sound')
local s16<const> = require('game/words').signed16
local moves<const>: *u16 = poses.program+516 -- b43c, b448, b488, b6c2, b6d6
local wait<const> = coroutine.yield

-- 7622/76ca: first positive opponent record in the offset hit box.
-- Unlike 7692 (a slide) a victim does not have to be carrying the ball.
local probe<const> = function(m,a,reach,effect)
	local dx<const>,dy<const> = geo.vector(a.facing,reach)
	local x<const>,y<const> = a.x+dx//0x20000,a.y+dy//0x20000
	local v<const> = relations.opponent_at(m,a,x,y)
	if not v then return false end
	hit(v,a,effect)
	if effect==8 then v.facing=a.facing;v.target=a.facing end -- b42e reverses 765c
	return true
end

-- ca84 / cb0c / ca18 use the same vertical step and DBRA pose timing.
-- Only ca18 advances X before testing for landing and probes behind the boot.
local leap<const> = function(m,a,pc,h)
	local side_kick<const> = pc>=16
	local directional<const> = pc==12
	local dx,dy
	if side_kick then dx=a.facing==0 and 20 or -20;dy=0
	else dx,dy=geo.vector(h,48);dx,dy=dx//0x20000,dy//0x20000 end
	local z,vz=0,32
	while true do
		local raw<const> = moves[pc+1]
		for i=0,moves[pc] do
			z=z+vz
			if side_kick then a.x=s16(a.x+dx) end
			if z<0 then
				sound.play(0x25);a.draw_z=0;a.shadowless=false;a.kick_graphic=0;a.duel=nil;return
			end
			vz=vz-3
			if side_kick then
				-- b6ae is MOVEQ #$80 (-128), not MOVE.W #$0080.
				if probe(m,a,-128,9) then sound.play(0x2b) end
			else
				a.x=s16(a.x+dx);a.y=s16(a.y+dy);probe(m,a,64,8)
			end
			a.draw_z=z;a.shadowless=raw&0xc000==0
			a.kick_graphic=(raw&0x3fff)+(directional and (((a.facing+16)&255)>>5) or 0)
			wait()
		end
		pc=pc+2
	end
end

-- a3ae..a3da: direction relative to the mark selects a fixed composite
-- strip (b3ec) or eight directional composites (b454). Neither calls 2071a.
local close_a<const> = function(m,a,x,y)
	local v<const>,h<const> = a.mark,a.target
	local diff<const> = (geo.polar(x-v.x,y-v.y)-v.facing+16)&0xe0
	local pc=12
	if diff==128 then a.facing=(h+64)&128;a.target=a.facing;pc=a.facing==0 and 6 or 0 end
	a.pursuing=false;a.duel=coroutine.wrap(leap);a.duel(m,a,pc,h)
end

local b<const> = function(m,a,x,y,nibble)
	for i=1,10 do relations.scan(m,a,x,y) end -- bece publishes all ten before selecting a technique
	local d<const>,v<const> = a.mark_dist,a.mark
	if d<0x9000 then
		if grapple.attempt(m,a,x) then return true end -- b490 falls through to bb24 on refusal
	elseif d<0xc4000 and nibble~=14 and nibble~=13 then
		local diff<const> = (geo.polar(x-v.x,y-v.y)-v.facing+16)&0xe0
		if nibble~=15 and diff==128 then
			grapple.lunge(m,a);return true
		elseif nibble~=15 then
			a.facing=(a.target+64)&128;a.target=a.facing;a.pursuing=false
			a.duel=coroutine.wrap(leap);a.duel(m,a,a.facing==0 and 16 or 26,a.facing);return true
		end
		-- Other mid-range holds have their own attack/victim programs.
		-- Only the neutral path at a474/a480 rejoins the standing strike.
		if diff~=0 or (a.captain and
			(m.teams[a.side].duel_level>=8 or (m.tick+m.field_clock)&1~=0)) then return false end
	end
	-- bb24 is a committed four-pose strike even when nobody is in reach.
	a.facing=(a.target+64)&128;a.target=a.facing;a.pursuing=false
	if probe(m,a,256,9) then sound.play(0x1d) end
	poses.start(a,0x2a9+(a.facing>>5),253,1)
	return true
end
return {b=b,close_a=close_a}

local stands<const> = require('game/stands')
local sound<const> = require('game/sound')
local actor<const> = require('game/set_piece_actor')
local field<const> = require('game/field_restart').take
local keeper<const> = require('game/keeper_goal_kick').take
local slide<const> = require('game/score').slide
local goal_kick<const>,corner<const>,throw_in<const> = 0,1,actor.throw_in

-- 17578: remember where the ball went OUT, not where it rolls to later.
-- The signed announcement follows the ROM controller, not the taker's kit.
local begin<const> = function(m)
	local b<const> = m.ball
	local x<const>,y<const> = m.line_x,m.line_y
	local side<const> = 1-(b.flags&1)
	local kind
	if b.flags&32==0 then kind=throw_in
	elseif (x<0)==(side==1) then kind=goal_kick
	else kind=corner end
	local g<const> = {kind=kind,side=side,x=x,y=y,age=0}
	if kind==corner then
		g.quadrant=(x<0 and 1 or 0)+(y>0xe80 and 2 or 0)
		g.x=x<0 and -0x1a80 or 0x1a80;g.y=y>0xe80 and 0x1980 or 0x80
		m.stop_x,m.stop_y=g.x,g.y
	end
	stands.interruption();m.set_piece=g;m.phase=3;b.flags=b.flags|0x800;m.line_pending=false
	if kind~=goal_kick then m.ref.signal=g end
end

-- At +30 the controller interrupts task 08/09/0a; those actors issue on
-- their NEXT slot. Task 31 drops its caption AFTER the field slots at +124.
local advance<const> = function(m)
	local g<const> = m.set_piece
	g.age=g.age+1
	if g.age==30 then
		if g.kind==throw_in then g.y=g.y>0xe80 and 0x1980 or 0x80 end
		m.stop_x,m.stop_y=g.x,g.y
		g.taker=g.kind==goal_kick and m.players[g.side*11+11] or actor.pick(m,g.side,g.x,g.y)
		g.taker.set_task=coroutine.wrap(g.kind==goal_kick and keeper or field)
		for i=1,22 do
			local a<const> = m.players[i]
			if a~=g.taker and a.slot~=10 then a.place=1 end
		end
	end
	-- 23d7e..23dee issues the ROM caption cue when the sign has slid in.
	if g.age==41 then sound.play(g.kind==throw_in and 0x09 or (g.kind==corner and 0x0a or 0x0c)) end
	if g.age>=3 and g.age<124 then m.score.caption=3+g.kind;m.score.slide=-slide(g.age-3)
	elseif g.age==124 then m.score.caption=0 end
end

return {begin=begin,advance=advance,goal_kick=goal_kick,corner=corner,throw_in=throw_in}

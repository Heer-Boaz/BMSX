local start<const> = require('tests/cabinet_start').start
local join<const> = function(t,coop)
	start(t)
	t:wait_until('live game',function() return tournament.current:has_tag('live_play') end,460)
	t:press('Digit6',4)
	t:wait_until('right coin credited',function() return tournament.current.credits==2 end,20)
	t:press('Digit2',4)
	local p<const>,q<const> = tournament.current.cup.pads[0],tournament.current.cup.pads[1]
	assert(tournament.current.stations[1].director.current_id=='member' and tournament.current.credits==1 and tournament.current.score.minutes>=2)
	t:press('KeyD',4);assert(q.member==7)
	t:press('KeyF',4);assert(tournament.current.stations[1].director.current_id=='team')
	if coop then t:press('KeyW',4) end
	t:press('KeyG',4)
	t:wait_until('2P in play',function() return q.actor~=nil end,90)
	assert(q.side==(coop and 0 or 1) and p.side==0 and p.actor~=q.actor)
	t:down('ArrowRight');t:down('KeyW')
	t:wait_until('opposite switches published together',function() return p.actor.command==55 and q.actor.command==62 end,24)
	-- Both markers may switch to a nearer teammate while the keys stay held.
	local a,b,x,y=p.actor,q.actor,p.actor.x,q.actor.y
	t:wait_until('two moving field actors',function()
		local moved<const> = a==p.actor and b==q.actor and a.x<x and b.y>y
		a,b=p.actor,q.actor;x,y=a.x,b.y
		return moved
	end,90)
	t:up('ArrowRight')
	t:wait_until('P2 still holds up',function() return p.actor.command==63 and q.actor.command==62 end,24)
	t:up('KeyW');t:capture(coop and 'two teammates' or 'two opponents')
end
return {kind='integration',tests={
	versus_two_keysets=function(t) join(t,false) end,
	coop_two_keysets=function(t) join(t,true) end,
}}

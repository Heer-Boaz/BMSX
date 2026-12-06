local sound<const> = require('game/sound')
local match<const> = require('game/match')
local cup<const> = require('game/cup')
local finish<const> = require('game/full_time')
local controls<const> = require('game/controls')
local switches<const> = require('game/credit')
local title<const>,start<const> = -1,-2

-- The attract title (39e42) and the credit screen (1b4a2) are different
-- controllers. Only 1d8ce may debit the first credit; a held Start is not
-- a second edge when the member/field controller takes over.
local enter<const> = function(credits,keys)
	return {phase=credits==0 and title or start,tick=0,keys=keys,credits=credits}
end
local advance<const> = function(m,keys)
	if m.phase>=0 then
		local redraw<const>,next<const> = match.advance(m,keys)
		if m.result and m.result.scene==finish.attract then return true,enter(m.credits,m.keys) end
		return redraw,next
	end
	local edge<const> = switches.sample(m,keys)
	m.tick=m.tick+1
	if m.phase==title then
		if m.credits~=0 then m.phase=start;m.tick=0
		-- World 39e42 -> 3a124 -> 3a9d0. The title mark sounds
		-- once on the entrance, not as a looping selection tune.
		elseif m.tick==0xd3 then sound.play(0x34) end
	elseif m.tick>=3 and edge&0x8080~=0 then
		local port<const> = edge&128~=0 and 0 or 1
		local season<const> = cup.new(port==0 and 0x13 or 0x0b,port==0 and 0 or 7,port)
		local next<const> = match.new(season,6,1,3,0)
		next.keys=keys;next.credits=m.credits-1
		if edge&0x8080==0x8080 then controls.join(next,0x8000) end
		return true,next
	end
	return true
end
return {enter=enter,advance=advance,title=title,start=start}

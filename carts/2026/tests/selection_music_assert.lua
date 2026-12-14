local cabinet<const> = require('game/cabinet')
local band<const> = require('game/music').band
local active<const>: *word = 0x08000154 -- APU active voice mask
return {kind='integration',tests={
	paid_prompt_plays_beside_credit=function(t)
		t:wait_until('unpaid title',function() return tournament and tournament.current.phase==cabinet.title end,100)
		assert((*active&band.mask)==0)
		t:press('Digit5',3)
		t:wait_until('first chord and coin overlap',function()
			local mask<const> = *active
			local keys<const> = mask&band.mask
			return tournament.current.phase==cabinet.start and mask&~band.mask~=0 and keys&(keys-1)~=0
		end,40)
		t:wait_ticks(50)
		t:press('Digit6',3)
		assert(tournament.current.credits==2 and (*active&band.mask)~=0 and (*active&~band.mask)~=0)
		t:press('Digit2',4)
		t:wait_until('player two selecting with music',function()
			return tournament.current.phase==cabinet.choose and tournament.current.ports[1].paid and (*active&band.mask)~=0
		end,30)
	end,
}}

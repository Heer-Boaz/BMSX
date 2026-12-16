local aem<const> = require('cartlib/aem')
local assets<const> = require('bmsx/assets')
local apu<const>: *word = 0x08000120
return {kind='integration',tests={
	paid_prompt_plays_beside_credit=function(t)
		t:wait_until('unpaid title',function() return tournament and tournament.current==tournament and tournament.credits==0 and not tournament.selection end,100)
		assert(not aem.current('music'))
		t:press('Digit5',3)
		t:wait_until('first chord and coin overlap',function()
			local band<const> = aem.current('music', assets.audio_selection)
			if not band then return false end
			local mask<const> = apu[13]
			local keys<const> = mask&band.mask
			return tournament.credits==1 and not tournament.selection and mask&~band.mask~=0 and keys&(keys-1)~=0
		end,40)
		t:wait_ticks(50)
		local band<const> = aem.current('music', assets.audio_selection)
		t:press('Digit6',3)
		t:wait_until('second chime over music',function()
			return tournament.current.credits==3 and (apu[13]&band.mask)~=0 and (apu[13]&~band.mask)~=0
		end,40)
		t:press('Digit2',4)
		t:wait_until('player two selecting with music',function()
			return tournament.ports and tournament.ports[1].paid and (apu[13]&band.mask)~=0
		end,30)
		assert(apu[25] == 0 and apu[26] == 0, 'late or dropped APU commands')
	end,
}}

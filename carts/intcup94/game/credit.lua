local sound<const> = require('game/sound')
-- World cabinet fdc / 12e0: accept one coin on closure, up to nine.
-- Keep the physical switch latch across attract, the game and continue.
local sample<const> = function(state,keys)
	local pressed<const> = keys&~state.keys
	state.keys=keys
	for bit=6,14,8 do
		if pressed&(1<<bit)~=0 and state.credits<9 then
			state.credits=state.credits+1;sound.play(0x5f) -- accepted pulse, 0296
		end
	end
	return pressed
end
return {sample=sample}

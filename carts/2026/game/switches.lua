local sound<const> = require('game/sound')
-- World cabinet fdc / 12e0: accept one coin on closure, up to nine.
-- Keep the physical switch latch across attract, the game and continue.
local sample<const> = function(state,keys)
	local changed<const> = keys~state.keys
	local pressed<const> = keys&changed
	state.keys=keys
	for bit=6,14,8 do
		if pressed&(1<<bit)~=0 and state.credits<9 then
			state.credits=state.credits+1;sound.play(0x5f) -- accepted pulse, 0296
		end
	end
	return pressed,changed
end
-- 074E: the cabinet's $70 is A/B/C. The packed host input keeps
-- coins at bits 6/14 and the two C buttons at 16/17.
local shared_actions<const> = function(keys)
	return ((keys | keys>>8) & 0x30) | ((keys | keys>>1) & 0x10000)
end
return {sample=sample,actions={[0]=0x10030,0x23000},shared_actions=shared_actions}

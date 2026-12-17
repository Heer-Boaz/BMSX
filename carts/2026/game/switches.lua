local sound<const> = require('game/sound')
-- World 6172 / 1030 / 11F8 / 1230: the two chutes share the counter.
-- A coin buys one credit on the left, two on the right, with one chime.
-- Keep the physical switch latch across attract, the game and continue.
local sample<const> = function(state,keys)
	-- 0FD8 / 1784: service earlier coins before sampling either chute.
	-- The five quiet turns count down only while another chime is pending.
	if state.pending_chimes ~= 0 then
		if state.chime_wait == 0 then
			state.pending_chimes = state.pending_chimes - 1
			state.chime_wait = 5
			sound.play(0x5f)
		else
			state.chime_wait = state.chime_wait - 1
		end
	end
	local changed<const> = keys~state.keys
	-- 156A / 15E0: the active-low coin contact pays on reopening.
	local released<const> = state.keys & changed
	state.keys=keys
	-- 103C / 1054 precede the shared lockout at 107A.
	if released & 0x4040 ~= 0 and state.credits < 9 then
		if released & 0x40 ~= 0 then
			state.credits = state.credits + 1
			state.pending_chimes = state.pending_chimes + 1
		end
		if released & 0x4000 ~= 0 then
			state.credits = math.min(9, state.credits + 2)
			state.pending_chimes = state.pending_chimes + 1
		end
	end
	return keys & changed,changed
end
-- 074E: the cabinet's $70 is A/B/C. The packed host input keeps
-- coins at bits 6/14 and the two C buttons at 16/17.
local shared_actions<const> = function(keys)
	return ((keys | keys>>8) & 0x30) | ((keys | keys>>1) & 0x10000)
end
return {sample=sample,actions={[0]=0x10030,0x23000},shared_actions=shared_actions}

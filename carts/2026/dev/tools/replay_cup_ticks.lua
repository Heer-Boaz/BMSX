-- Offline regression entry. Replay one paid cup from cabinet inputs only.
-- Judge each qualification by the teams and the score, not by the route
-- through the match, the presentation or the random-number stream.
module<entry>
local rom<const> = require('bmsx/assets')
local vblank<const> = require('cartlib/gx/vblank')
local session<const> = require('game/session')
local buttons<const>: *u8 = rom.bin_ic_test_buttons_addr
local world<const> = require('cartlib/world/world')
require('cartlib/gx/display').reset_320x240_arcade()
world.configure({
	framebuffer_count=2, gameplay_interval_vblanks=1, frame_interval_vblanks=1,
	spaces={'main'}, ticks={session.gameplay_tick},
})
session.register()
local director<const> = world.spawn('session')
world.start()
local rounds<const> = {
	{opponent=6, goals=5}, {opponent=9, goals=4}, {opponent=7, goals=1},
	{opponent=17, goals=2}, {opponent=5, goals=1}, {opponent=16, goals=4},
	{opponent=26, goals=3},
}
local wins = 0
local progress
local qualify<const> = function(match)
	local goals<const> = match.score.goals
	wins = wins + 1
	local expected<const> = rounds[wins]
	assert(match.teams[0].id == 19 and match.teams[1].id == expected.opponent, 'opponent in round '..wins)
	assert(goals[0] == expected.goals and goals[1] == 0, 'round '..wins..': '..goals[0]..'-'..goals[1])
end
for tick=1,rom.bin_ic_test_buttons_len do
	local before<const> = director.current
	director.buttons=buttons[tick-1]
	world.update()
	local match<const> = director.current
	if before ~= match and match ~= director then
		if not progress then progress = match.cup.progression end
		assert(progress:get('round') == wins + 1, 'next round after '..wins..' wins')
		match:on({event='cup.qualified', handler=qualify})
	end
	if tick%64==0 then vblank.wait() end
end
assert(wins == #rounds and progress:get('champion'), 'cup not won')
assert(director.current == director and director.credits == 0, 'expected return to unpaid cabinet')
print('CUP TICK REPLAY OK',rom.bin_ic_test_buttons_len,wins)
while true do vblank.wait() end

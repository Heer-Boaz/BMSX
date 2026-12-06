local apu<const> = require('cartlib/apu')
local rom<const> = require('cartlib/rom_dir')
local player<const> = require('game/music_player')
local score<const> = function(stem)
	local addr<const> = rom.resource('ic_'..stem..'_music').addr
	local h<const>: *u32 = addr
	return {addr=addr,bank=apu.source(rom.audio('ic_'..stem..'_keys')),voices=h[7]}
end
local selection<const> = score('selection')
return {band=player.new(0,selection.voices),announcer=player.new(8,2),
        selection=selection,foul=score('foul'),exit=score('exit'),
        goal=score('goal'),goal2=score('goal2'),goal_call=score('goal_call')}

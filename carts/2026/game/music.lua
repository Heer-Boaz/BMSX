local rom<const> = require('bmsx/assets')
local player<const> = require('game/music_player')
local mixer<const> = require('audio/mixer')
return {
	band=player.new(mixer.band),announcer=player.new(mixer.voice),
	selection=rom.bin_ic_selection_music_addr,round_clear=rom.bin_ic_round_clear_music_addr,
	ending=rom.bin_ic_ending_music_addr,game_over=rom.bin_ic_game_over_music_addr,
	penalty=rom.bin_ic_penalty_music_addr,foul=rom.bin_ic_foul_music_addr,exit=rom.bin_ic_exit_music_addr,
	goal_fanfare=rom.bin_ic_goal_music_addr,goal_encore=rom.bin_ic_goal2_music_addr,
	goal_call=rom.bin_ic_goal_call_music_addr,even_goal=rom.bin_ic_even_goal_music_addr,
	super_goal=rom.bin_ic_super_goal_music_addr
}

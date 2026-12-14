local rom<const> = require('bmsx/assets')
local player<const> = require('game/music_player')
local score<const> = function(addr,bank,bytes,first)
	local h<const>: *u32 = addr
	return {addr=addr,bank=bank,bytes=bytes,voices=h[7],first=first}
end
local selection<const> = score(rom.bin_ic_selection_music_addr,rom.audio_ic_selection_keys_addr,rom.audio_ic_selection_keys_len,0)
return {
	band=player.new(selection.voices),announcer=player.new(2),
	selection=selection,round_clear=score(rom.bin_ic_round_clear_music_addr,rom.audio_ic_round_clear_keys_addr,rom.audio_ic_round_clear_keys_len,0),
	ending=score(rom.bin_ic_ending_music_addr,rom.audio_ic_ending_keys_addr,rom.audio_ic_ending_keys_len,0),
	game_over=score(rom.bin_ic_game_over_music_addr,rom.audio_ic_game_over_keys_addr,rom.audio_ic_game_over_keys_len,0),
	penalty=score(rom.bin_ic_penalty_music_addr,rom.audio_ic_penalty_keys_addr,rom.audio_ic_penalty_keys_len,0),
	foul=score(rom.bin_ic_foul_music_addr,rom.audio_ic_foul_keys_addr,rom.audio_ic_foul_keys_len,0),
	exit=score(rom.bin_ic_exit_music_addr,rom.audio_ic_exit_keys_addr,rom.audio_ic_exit_keys_len,0),
	goals={[0x54]=score(rom.bin_ic_goal_music_addr,rom.audio_ic_goal_keys_addr,rom.audio_ic_goal_keys_len,0),[0x79]=score(rom.bin_ic_goal2_music_addr,rom.audio_ic_goal2_keys_addr,rom.audio_ic_goal2_keys_len,0)},
	goal_call=score(rom.bin_ic_goal_call_music_addr,rom.audio_ic_goal_call_keys_addr,rom.audio_ic_goal_call_keys_len,8),
	even_goal=score(rom.bin_ic_even_goal_music_addr,rom.audio_ic_even_goal_keys_addr,rom.audio_ic_even_goal_keys_len,10),
	super_goal=score(rom.bin_ic_super_goal_music_addr,rom.audio_ic_super_goal_keys_addr,rom.audio_ic_super_goal_keys_len,10)
}

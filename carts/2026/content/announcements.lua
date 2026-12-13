-- Positions are the resting composition. The caller supplies the slide.
local rounds<const>,digits<const> = {},{}
for i=1,7 do rounds[i]='announce_round_'..i end
for i=0,9 do digits[i]='score_'..i end
return {
	rounds=rounds,digits=digits,
	captions={
		[2]={image='announce_kick_off',x=48,y=96,w=224,h=48},
		[3]={image='announce_goal_kick',x=32,y=96,w=256,h=48},
		[4]={image='announce_corner_kick',x=0,y=96,w=320,h=48},
		[5]={image='announce_throw_in',x=48,y=96,w=224,h=48},
		[6]={image='announce_time_up',x=48,y=96,w=208,h=48},
		[7]={image='announce_game_over',x=16,y=96,w=288,h=48},
		[10]={image='announce_foul',x=96,y=96,w=128,h=48},
		[11]={image='announce_yellow_card',x=32,y=64,w=256,h=96},
		[12]={image='announce_red_card',x=32,y=96,w=256,h=48},
		[13]={image='announce_exit',x=96,y=96,w=112,h=48},
		[14]={image='announce_free_kick',x=32,y=96,w=256,h=48},
	},
}

local score<const>,clock<const>,flags<const> = {},{},{}
for digit=0,9 do
	score[digit]='hud_score_'..digit
	clock[digit]='hud_clock_'..digit
end
for team=0,39 do
	for phase=0,2 do flags[3*team+phase]='hud_flag_'..team..'_'..phase end
end

return {
	score=score,clock=clock,flags=flags,
	seats={[0]='hud_seat_1','hud_seat_2'},
	cursor={[0]='hud_cursor_0','hud_cursor_1'},
}

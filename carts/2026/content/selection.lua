-- The selection board and the cup draw share the same team slots.
-- Do not key by the lettering: two countries have the same abbreviation.
local flags<const>,names<const> = {},{}
for team=0,39 do
	flags[team]='flag_'..team
	names[team]='country_'..team
end
local countdown<const>,credits<const> = {},{}
for digit=0,9 do
	countdown[digit]='countdown_'..digit
	credits[digit]='prompt_digit_'..digit
end
local sparks<const>,rounds<const> = {},{}
for i=0,7 do sparks[i]='spark_'..i end
for i=1,7 do rounds[i]='round_'..i end

return {
	flags=flags,names=names,countdown=countdown,credits=credits,sparks=sparks,rounds=rounds,
	seats={[0]='seat_1','seat_2'},
	members={[0]='member_cursor_1','member_cursor_2'},
	cursors={[0]='team_cursor_1','team_cursor_2'},
	paired={[0]='team_cursor_2','team_cursor_pair'},
}

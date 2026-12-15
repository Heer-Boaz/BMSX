local rom<const> = require('bmsx/assets')
local timeline<const> = require('cartlib/timeline/timeline')
local clock<const> = require('cartlib/timeline/clock_source')
local slide<const> = require('content/announcements').slide

local call<const>, run<const>, grab<const> = 6, 32, 90
local toss<const>, land<const>, tie<const> = 98, 126, 150
local shoulder<const>, sprint<const>, exit<const> = 178, 198, 246
local sign<const> = {image=rom.image_announce_spain_addr, x=32, y=52, w=256, h=96}

local events<const> = {
	{frame=call, event='show_coaches', direction='forward'},
	{frame=23, event='coach_whistle', direction='forward'},
	{frame=23, event='watch_piet', direction='forward'},
	{frame=grab-4, event='hide_coaches', direction='forward'},
	{frame=toss, event='sack_leap', direction='forward'},
	{frame=land, event='sack_landing', direction='forward'},
	{frame=land-10, event='into_sack', direction='forward'},
	{frame=tie, event='sack_tied', direction='forward'},
	{frame=shoulder, event='sack_lift', direction='forward'},
	{frame=sprint+40, event='spain_call', direction='forward'},
}

-- One field-size atlas, two four-pose strides. The second run carries the
-- full weight over the shoulder and the sound lands on the passing feet.
local approach<const> = {rom.image_piet_run_reach_addr, rom.image_piet_run_pass_addr,
	rom.image_piet_run_extend_addr, rom.image_piet_run_land_addr}
local escape<const> = {rom.image_piet_sprint_reach_addr, rom.image_piet_sprint_pass_addr,
	rom.image_piet_sprint_extend_addr, rom.image_piet_sprint_land_addr}
local poses<const> = {{frame=0,value=0}}
for i=0,11 do poses[#poses+1] = {frame=run+i*4,value=approach[i%4+1]} end
poses[#poses+1] = {frame=grab-10,value=rom.image_piet_brake_addr}
poses[#poses+1] = {frame=grab-5,value=rom.image_piet_bend_addr}
poses[#poses+1] = {frame=grab,value=rom.image_piet_grab_addr}
poses[#poses+1] = {frame=toss+3,value=rom.image_piet_lift_addr}
poses[#poses+1] = {frame=land-11,value=rom.image_piet_open_addr}
poses[#poses+1] = {frame=tie-5,value=rom.image_piet_pull_addr}
poses[#poses+1] = {frame=tie,value=rom.image_piet_tie_addr}
poses[#poses+1] = {frame=shoulder,value=rom.image_piet_shoulder_addr}
for i=0,11 do
	local step<const> = sprint + i*4
	poses[#poses+1] = {frame=step,value=escape[i%4+1]}
	if i%2==1 then events[#events+1]={frame=step,event='sack_step',direction='forward'} end
end
poses[#poses+1] = {frame=exit,value=0}
events[#events+1] = {frame=exit-2,event='watch_piet',direction='forward'}
events[#events+1] = {frame=exit,event='show_passenger',direction='forward'}
events[#events+1] = {frame=exit+8,event='back_to_ball',direction='forward'}

return {
	phase='physical', clock_source=clock.manual, frames=timeline.range(sprint+122),
	tracks = {
		{kind='event',keys=events},
		{kind='value',interpolation='step',path={'piet','cel'},keys=poses},
		-- World X relative to the selected player. Arms reach out first,
		-- then the mouth of the sack moves under the airborne player.
		{kind='value',interpolation='linear',path={'piet','distance'},keys={
			{frame=0,value=1260},{frame=run,value=1260},{frame=grab-10,value=197},
			{frame=grab,value=162},{frame=toss,value=155},{frame=toss+5,value=90},
			{frame=land-11,value=72},{frame=tie,value=72},
			{frame=tie+4,value=90},{frame=tie+7,value=60},{frame=tie+10,value=86},
			{frame=tie+14,value=72},{frame=tie+21,value=72},{frame=tie+24,value=90},
			{frame=shoulder,value=68},{frame=sprint-4,value=68},{frame=exit,value=-1320},
		}},
		{kind='value',interpolation='step',path={'piet','braced'},keys={
			{frame=0,value=false},{frame=grab,value=true},
		}},
		{kind='value',interpolation='step',path={'piet','toss'},keys={
			{frame=0,value=0},{frame=toss,value=1},{frame=toss+7,value=2},
			{frame=toss+14,value=3},{frame=land-10,value=1},
		}},
		{kind='value',interpolation='linear',path={'piet','lift'},keys={
			{frame=0,value=0},{frame=toss,value=0},{frame=toss+4,value=102},
			{frame=toss+9,value=167},{frame=toss+13,value=174},{frame=toss+17,value=151},
			{frame=land,value=0},
		}},
		-- Piet takes over the paired throw pose. Fold it legs first into
		-- the sack, instead of hiding a full-size player in one tick.
		{kind='value',interpolation='linear',path={'piet','tuck'},keys={
			{frame=0,value=0},{frame=land-11,value=0},{frame=land-10,value=256},
			{frame=land-5,value=170},{frame=land-1,value=70},{frame=land,value=0},
		}},
		-- A last look over the rim before the drawstring closes.
		{kind='value',interpolation='linear',path={'piet','peek'},keys={
			{frame=0,value=0},{frame=land+3,value=0},{frame=land+7,value=13},
			{frame=tie-10,value=13},{frame=tie-6,value=0},
		}},
	},
	apply = function(match, frame)
		local score<const> = match.score
		score.coach_fade = (frame-call)//3
		if frame>=sprint and frame<sprint+120 then
			score.banner = sign
			score.slide = -match.piet.direction * slide(frame-sprint)
		else
			score.banner = nil
		end
	end,
}

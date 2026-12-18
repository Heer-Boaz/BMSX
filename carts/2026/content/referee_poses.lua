local timeline<const> = require('cartlib/timeline/timeline')
local clock<const> = require('cartlib/timeline/clock_source')

-- 2157A, 215CE, 21100, 21110, 214DA. Times are relative to the official's
-- first field turn in the action. A held cel can still contain a sound cue.
local motion<const> = function(duration, poses, events)
	local tracks<const> = {{kind='value',interpolation='step',path={'pose'},keys=poses}}
	if events then tracks[2]={kind='event',keys=events} end
	return {phase='physical',clock_source=clock.manual,frames=timeline.range(duration),tracks=tracks}
end

-- 21518: the referee keeps answering the players until reassigned.
local protest<const> = motion(44,{
	{frame=0,value=0x1292},{frame=6,value=0x1291},
	{frame=22,value=0x1292},{frame=28,value=0x1293},
})
protest.playback_mode='loop'

-- 212FC/21326: the opening revolution precedes all six table entries.
-- On the final octant 21344 already spends the first tick of the exit turn.
local turns<const> = {}
local turn_time=0
for _,duration in ipairs({1,1,2,2,3,4,5}) do
	for octant=1,8 do
		turns[#turns+1]={frame=turn_time,value=octant}
		turn_time=turn_time+duration
	end
end

-- 213bc: the three-cel loop gives way to a second, two-layer fall.
local fall<const> = {}
for frame=0,58,4 do fall[#fall+1]={frame=frame,value=0x1262+(frame >>> 2)%3} end
local fall_time=59
for i,hold in ipairs({4,4,4,5,5,5,5,5,5,8,12,14,18,22,26,30,72}) do
	local pose<const> = i<=12 and 0x1264+i or 0x126e+math.abs((i-14)%4-2)
	fall[#fall+1]={frame=fall_time,value=pose}
	fall_time=fall_time+hold
end

local stagger<const> = {
	{frame=0,value=0x125d},{frame=36,value=0x125e},{frame=42,value=0x125f},
	{frame=48,value=0x1260},{frame=54,value=0x125f},{frame=60,value=0x125e},
	{frame=66,value=0x125f},{frame=72,value=0x1260},{frame=78,value=0x125f},
	{frame=84,value=0x125e},{frame=90,value=0x125f},{frame=96,value=0x1260},
	{frame=102,value=0x125f},{frame=122,value=0x1261},{frame=132,value=0x1257},{frame=142,value=0x1258},
}

-- 21126: watch for 69 turns, reel for 140, then finish with the same
-- stagger as a ball contact. The colour returns while he is still down.
local startled<const> = {
	{frame=0,value=0},{frame=69,value=0x1259},{frame=81,value=0x125a},
	{frame=89,value=0x125b},{frame=93,value=0x125c},{frame=105,value=0x125d},
}
for _,key in ipairs(stagger) do
	startled[#startled+1]={frame=209+key.frame,value=key.value}
end
local surprise<const> = motion(209+152,startled,{{frame=209+132,event='plant_foot',direction='forward'}})
surprise.apply=function(official,frame)
	if frame==69 then official.facing=(official.facing+64)&128 end
	local bank<const> = frame<210 and 0x1a0+math.min(14,frame >>> 2) or 0x1af+math.min(14,(frame-210) >>> 2)
	official.blush=bank-0x18
end

return {
	spin=motion(turn_time-1,turns),
	fall=motion(fall_time,fall),
	stand=motion(20,{{frame=0,value=0x1257},{frame=10,value=0x1258}}),
	stumble=motion(19,{
		{frame=0,value=0x1259},{frame=5,value=0x125a},{frame=10,value=0x125b},{frame=15,value=0x125c},
	}),
	stagger=motion(152,stagger,{{frame=132,event='plant_foot',direction='forward'}}),
	surprise=surprise,
	service_wait={phase='physical',clock_source=clock.manual,frames=timeline.range(80)},
	whistle=motion(31,{
		{frame=0,value=0x1298},{frame=7,value=0x12a0},
	},{{frame=11,event='blow_whistle',direction='forward'}}),
	gesture=motion(56,{
		{frame=0,value=0x12a9},{frame=16,value=0x12aa},
	}),
	evade=motion(16,{
		{frame=0,value=0x1251},{frame=5,value=0x1252},{frame=10,value=0x1253},
	}),
	regain_balance=motion(100,{
		{frame=0,value=0x1254},{frame=56,value=0x1255},{frame=67,value=0x1256},
		{frame=78,value=0x1257},{frame=89,value=0x1258},
	},{{frame=56,event='plant_foot',direction='forward'}}),
	card=motion(88,{
		{frame=0,value=0x1289},{frame=6,value=0x128a},{frame=12,value=0x128b},
		{frame=76,value=0x128a},{frame=82,value=0x1289},
	}),
	point=motion(56,{
		{frame=0,value=0x12af},{frame=16,value=0x12b0},
	}),
	standing=0x1201, whistle_body=0x1209, run=0x1211,
	protest=protest, gesture_body=0x12ae, pointing_body=0x12a8,
}

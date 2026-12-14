local timeline<const> = require('cartlib/timeline/timeline')
local clock<const> = require('cartlib/timeline/clock_source')

-- 2157A, 215CE, 21100, 21110, 214DA. Times are relative to the official's
-- first field turn in the action. A held cel can still contain a sound cue.
local motion<const> = function(duration, poses, events)
	local tracks<const> = {{kind='value',interpolation='step',path={'pose'},keys=poses}}
	if events then tracks[2]={kind='event',keys=events} end
	return {phase='physical',clock_source=clock.manual,frames=timeline.range(duration),tracks=tracks}
end

return {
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
	stand_back=0x11f9, stand_middle=0x1201, stand_front=0x1209, run=0x1211,
	card_body=0x1288, gesture_body=0x12ae, pointing_body=0x12a8,
}

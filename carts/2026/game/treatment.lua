local timeline<const> = require('cartlib/timeline/timeline')
local clock<const> = require('cartlib/timeline/clock_source')
local camera<const> = require('video/camera')
local roster<const> = require('services/roster')
local stands<const> = require('game/stands')
local aem<const> = require('cartlib/aem')

-- 22d88/22eb2/22ed6. After their approach the two attendants hold
-- their last drawing until the camera leaves them behind.
local attendants<const> = {
	{delay=160, speed=12, stop=-128, y=128, base=0x1465, poses=timeline.build_frame_sequence({
		{hold=6,value=6},{hold=6,value=7},{hold=6,value=8},{hold=6,value=9},
		{hold=8,value=10},{hold=8,value=11},{value=12},
	})},
	{delay=120, speed=19, stop=-256, y=-448, base=0x141b, poses=timeline.build_frame_sequence({
		{hold=4,value=6},{hold=14,value=7},{hold=7,value=9},{hold=90,value=10},
		{hold=8,value=11},{hold=8,value=12},{hold=6,value=13},{hold=8,value=14},
		{hold=6,value=13},{hold=8,value=12},{hold=6,value=13},{hold=8,value=14},
		{hold=6,value=13},{hold=8,value=12},{hold=8,value=11},{hold=9,value=16},{value=17},
	})},
}
local lift<const> = timeline.build_frame_sequence({
	{hold=8,value=6},{hold=40,value=7},{hold=10,value=8},{hold=10,value=9},
	{hold=10,value=10},{hold=40,value=11},{hold=8,value=12},{hold=8,value=13},
})
local distance<const>,speed<const>,delay<const> = 0x580,20,440
local arrival<const> = delay+distance//speed+1
local summon<const> = function(match)
	local patient<const> = match.set_piece.patient
	local mirror<const> = (patient.facing+64)&128==0
	local crew<const> = {mirror=mirror, direction=mirror and -1 or 1, x=patient.x, y=patient.y, kit=patient.kit}
	for i=1,2 do
		local role<const> = attendants[i]
		crew[i]={ y=patient.y+role.y, steps=(distance+role.stop+(mirror and -1 or 0))//role.speed }
	end
	crew[3]={y=patient.y-192}
	match.medics=crew
	match.tracking.lock,match.tracking.locked,match.tracking.offset_y=patient,true,32
	match:emit('interruption_music')
	stands.opening()
end

-- 23090 uses the same projected bounds for drawing and leaving the field.
local project_stretcher<const> = function(match,litter)
	local scale<const>,sx<const>,sy<const> = camera.project(match,litter.x,litter.y,0)
	litter.scale,litter.sx,litter.sy=scale,sx,sy
	litter.visible=scale>0 and sx>= -264 and sx<344 and sy>= -80 and sy<240
end

local approach<const> = function(match,frame)
	local crew<const> = match.medics
	for i=1,2 do
		local role<const>,actor<const> = attendants[i],crew[i]
		local elapsed<const> = frame-role.delay
		if elapsed>0 and elapsed<=actor.steps+#role.poses then
			local offset<const> = elapsed<=actor.steps and (elapsed >>> 2)%6 or role.poses[elapsed-actor.steps]
			actor.graphic=role.base+offset
			actor.x=crew.x+crew.direction*math.min(role.stop,elapsed*role.speed-distance)
		end
	end
	local litter<const> = crew[3]
	if frame<=delay then return end
	match.stop_x,match.stop_y=crew.x,crew.y
	if frame<arrival then
		litter.x=crew.x+crew.direction*((frame-delay)*speed-distance)
		litter.pose=((frame-delay) >>> 2)%6
	else
		litter.x=crew.x
		litter.pose=lift[frame-arrival+1]
		-- 23188 hides the field actor just before the kit layer appears.
		if frame==arrival+46 then match.set_piece.patient.held_by=litter end
	end
	project_stretcher(match,litter)
end

-- 231ce: follow the carriers for 149 steps, then let them run out
-- of the tracking shot. The projection, not a timer, ends their run.
local carry<const> = function(match,frame)
	local crew<const>,patient<const> = match.medics,match.set_piece.patient
	local litter<const> = crew[3]
	litter.x=litter.x+crew.direction*speed
	litter.pose=14+((frame+1) >>> 2)%6
	if math.abs(litter.x-crew.x)<150*speed then patient.x=litter.x end
	match.stop_x=patient.x
	project_stretcher(match,litter)
end

local finish<const> = function(match)
	local restart<const> = match.set_piece
	restart.patient.state_machines:dispatch('carried_off')
	roster.remove(match,restart.patient)
	restart.patient,match.medics,match.cup.injury_fouls=nil,nil,0
	match.tracking.lock,match.tracking.offset_y=restart.offender,0
	aem.stop('music')
	return restart.red and '/red/objections' or '/caution_wait'
end

return {
	initial='call',
	update=function(match) match.timelines:advance('card_delay') end,
	states={
		call={timelines={card_delay={
			def={phase='physical',clock_source=clock.manual,frames=timeline.range(60)},
			on_finished='../approach',
		}}},
		approach={
			entering_state=summon,
			timelines={card_delay={
				def={phase='physical',clock_source=clock.manual,frames=timeline.range(arrival+#lift),apply=approach},
				on_finished='../carry',
			}},
		},
		carry={
			timelines={card_delay={
				def={phase='physical',clock_source=clock.manual,frames=timeline.range(24),playback_mode='loop',apply=carry},
			}},
			update=function(match)
				if not match.medics[3].visible then return '../clear' end
			end,
		},
		clear={timelines={card_delay={
			def={phase='physical',clock_source=clock.manual,frames=timeline.range(40)},
			on_finished=finish,
		}}},
	},
}

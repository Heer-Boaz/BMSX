local timeline<const> = require('cartlib/timeline/timeline')
local clock<const> = require('cartlib/timeline/clock_source')
local marker<const> = require('video/replay_buffer').marker
local weight<const> = require('rules/highlights')

-- 10204: only a paid side may request a replay. Never show two in a row.
local select_goal<const> = function(match)
	if match.teams[match.owner.side].count==0 then return false end
	local tape<const> = match.replay
	local sum=0
	for i=tape.last,tape.first,-1 do sum=sum+marker(i) end
	tape.previous=not tape.previous and sum>=0xa0
	return tape.previous
end

-- 105b2/105ea: cover the camera switch, hold two turns, reveal.
local cut<const> = function(match,frame)
	local tape<const> = match.replay
	local progress<const> = math.min(frame,43-frame,20)
	tape.cover=(frame<21) == tape.show and -progress or progress
	if frame==21 then tape.show=not tape.show end
end
local delay<const> = function(turns,target,apply)
	return {
		timelines={goal_board={
			def={phase='physical',clock_source=clock.manual,frames=timeline.range(turns),apply=apply},
			on_finished=target,
		}},
		update=function(self) self.timelines:advance('goal_board') end,
	}
end

-- 10360: a shot halves the remaining playback rate. A visible hit
-- also earns a second pass around the last point of contact.
local forward<const> = function(match)
	local tape<const> = match.replay
	if tape.wait then tape.wait=false;return end
	local event<const> = marker(tape.head)
	if event==weight.shot then tape.slow=true end
	if event==weight.impact then tape.contact=tape.head end
	if tape.head==tape.last then return '/replay/play/freeze' end
	tape.head=tape.head+1
	tape.wait=tape.slow
end
local rewind<const> = function(match)
	local tape<const> = match.replay
	if tape.head<=tape.contact then return '/replay/play/lead' end
	tape.head=tape.head-1
end
local backward<const> = function(match)
	local tape<const> = match.replay
	tape.head=math.max(tape.first,tape.head-1)
end
local normal<const> = function(match)
	local tape<const> = match.replay
	tape.head=math.min(tape.last,tape.head+1)
end
local slow<const> = function(match)
	local tape<const> = match.replay
	if tape.head==tape.last then return '/replay/play/end_hold' end
	tape.wait=not tape.wait
	if not tape.wait then tape.head=tape.head+1 end
end

local state<const> = {
	tags={'replay'},
	initial='enter',
	entering_state=function(match)
		local tape<const> = match.replay
		tape.head,tape.wait,tape.slow,tape.contact=tape.first,false,false,nil
	end,
	states={
		enter=delay(44,'/replay/play',cut),
		play={
			tags={'replay_skippable'},
			on={skip_replay='/replay/leave'},
			initial='still',
			states={
				still=delay(20,'/replay/play/forward'),
				forward={update=forward},
				freeze=delay(40,function(match)
					if match.replay.contact then return '/replay/play/rewind' end
					return '/replay/leave'
				end),
				rewind={update=rewind},
				lead=delay(35,'/replay/play/normal',backward),
				normal=delay(95,'/replay/play/reverse',normal),
				reverse=delay(95,'/replay/play/slow',backward),
				slow={update=slow},
				end_hold=delay(40,'/replay/leave'),
			},
		},
		leave=delay(44,'/return_to_pitch',cut),
	},
}
return {state=state,select_goal=select_goal}

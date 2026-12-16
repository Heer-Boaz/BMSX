local timeline<const> = require('cartlib/timeline/timeline')
local clock<const> = require('cartlib/timeline/clock_source')
local actors<const> = require('game/goal_actors')
local history<const> = require('video/replay_buffer')
local weight<const> = require('rules/highlights')

-- 17156 requests the replay before 1715C waits for the cast.
-- 10250 waits for the scoreboard, not for the scorer to leave the sideline.
local after_scoreboard<const> = function(match)
	if match.score.own_goal or match.teams[match.owner.side].count==0 then return '/await_cast' end
	local tape<const> = match.replay
	if not tape.previous then
		local first<const> = history.select_start(tape)
		if first then
			tape.first=first
			tape.previous=true
			return '/replay'
		end
	end
	tape.previous=false
	return '/await_cast'
end

-- 10276 / 1043A: the pitch keeps moving while visible. Switch the
-- picture under full cover; issue the return orders before revealing it.
local enter<const> = function(match,frame)
	local tape<const> = match.replay
	tape.cover=math.min(frame,44-frame,20)
	if frame==22 then tape.show=true end
	-- 10316..10320: two pictures are read under cover. The second
	-- is the still shown before the forward pass.
	if frame==25 and tape.head<tape.last then tape.head=history.advance(tape.head) end
end
local leave<const> = function(match,frame)
	match.replay.cover=-math.min(frame,43-frame,20)
	if frame==23 then
		match.replay.show=false
		actors.return_from_replay(match)
	end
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
	local following<const>,event<const> = history.advance(tape.head)
	if event==weight.shot then tape.slow=true end
	if event==weight.impact then tape.contact=tape.head end
	if tape.head==tape.last then return '/replay/play/freeze' end
	tape.head=following
	tape.wait=tape.slow
end
-- FF4E / FFEA: after reading the end marker the first reverse
-- sample presents the last picture again. A turn in mid-film does not.
local backward<const> = function(match)
	local tape<const> = match.replay
	if tape.wait then tape.wait=false
	elseif tape.head>tape.first then tape.head=history.rewind(tape.head) end
end
local rewind<const> = function(match)
	local tape<const> = match.replay
	if tape.head==tape.contact and not tape.wait then return '/replay/play/lead' end
	backward(match)
end
local normal<const> = function(match)
	local tape<const> = match.replay
	if tape.head<tape.last then tape.head=history.advance(tape.head)
	else tape.wait=true end
end
local slow<const> = function(match)
	local tape<const> = match.replay
	if tape.wait then tape.wait=false;return end
	if tape.head==tape.last then return '/replay/play/end_hold' end
	tape.head=history.advance(tape.head)
	tape.wait=true
end

local state<const> = {
	tags={'replay'},
	initial='enter',
	entering_state=function(match)
		local tape<const> = match.replay
		tape.head,tape.wait,tape.slow,tape.contact=tape.first,false,false,nil
	end,
	states={
		enter=delay(45,'/replay/play',enter),
		play={
			tags={'replay_skippable'},
			on={skip_replay='/replay/leave'},
			initial='still',
			states={
				still=delay(20,'/replay/play/forward'),
				forward={update=forward},
				-- 10384 and 1042A observe the end marker one turn later.
				freeze=delay(1+40,function(match)
					if not match.replay.contact then return '/replay/leave' end
					match.replay.wait=true
					return '/replay/play/rewind'
				end),
				rewind={update=rewind},
				-- 103C8 reads the previous sample: one more picture has
				-- already been presented when the 35-turn lead-in starts.
				lead=delay(1+35,'/replay/play/normal',backward),
				normal=delay(95,'/replay/play/reverse',normal),
				reverse=delay(95,'/replay/play/slow',backward),
				slow={update=slow},
				end_hold=delay(1+40,'/replay/leave'),
			},
		},
		leave=delay(44,'/await_cast',leave),
	},
}
return {state=state,after_scoreboard=after_scoreboard}

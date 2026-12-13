local fsm_library<const> = require('cartlib/fsm/library')
local timeline<const> = require('cartlib/timeline/timeline')
local clock_source<const> = require('cartlib/timeline/clock_source')

local sample<const> = function(self,tick,clip)
	local pose<const> = clip.frames[tick+1]
	if clip.arc then self.draw_z=clip.arc[tick+1] end
	if clip.apply then
		clip.apply(self,pose,tick)
	else
		self.action=pose
	end
end

local interrupt<const> = {interrupted='/ready'}

-- A footballer has one body: throws, flights and recoveries are mutually
-- exclusive. Each state supplies its strip and its own playback boundary
-- to the same physical Timeline. Only the field slot advances that clock.
local register<const> = function(ready,actions)
	local states<const> = {ready=ready}
	local duration=0
	for id,spec in pairs(actions) do
		local frames<const> = timeline.build_frame_sequence(spec.poses)
		-- An airborne strip ends on landing, holding its last drawing
		-- if the trajectory outlasts the authored poses.
		local length<const> = spec.arc and #spec.arc or #frames
		local last<const> = #frames
		for i=last+1,length do frames[i]=frames[last] end
		duration=math.max(duration,length)
		local clip<const> = {
			frames=frames, arc=spec.arc, apply=spec.apply,
			before=spec.before, motion=spec.motion, interruptible=spec.interruptible,
		}
		local enter<const> = spec.enter
		states[id]={
			entering_state=function(self)
				self.duel=clip
				if enter then enter(self) end
				if clip.motion then clip.motion(self,self.scene.members.match) end
			end,
			on=spec.interruptible and interrupt or spec.on,
			timelines={
				contact={
					play_options={frame_count=length,params=clip},
					on_finished=spec.finished,
				},
			},
		}
	end
	fsm_library.register('duel',{
		initial='ready',
		timelines={
			contact={
				autoplay=false,
				def={phase='physical', clock_source=clock_source.manual, playback_mode='once',
					frames=timeline.range(duration), apply=sample},
			},
		},
		states=states,
	})
end

local advance<const> = function(self,match)
	local clip<const> = self.duel
	if clip.before and clip.before(self,match) then return true end
	self.timelines:advance('contact')
	-- Entry issues sample zero and its motion. Never step the new action
	-- a second time on the same player's turn.
	if self.duel==clip and clip.motion then clip.motion(self,match) end
	return self.duel~=nil
end

return {register=register,advance=advance}

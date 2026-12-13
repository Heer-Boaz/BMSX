local timeline_playback<const> = require('cartlib/timeline/playback')

local timelinestart_index<const> = timeline_playback.start_index
local boundary_none<const> = timeline_playback.boundary.none
local boundary_loop<const> = timeline_playback.boundary.loop
local boundary_turn<const> = timeline_playback.boundary.turn
local sample_flag<const> = timeline_playback.evaluation_flag.sample
local wrapped_flag<const> = timeline_playback.evaluation_flag.wrapped
local initial_flag<const> = timeline_playback.evaluation_flag.initial

-- Playback mode is immutable program data. Frame traversal retains one
-- mode-specific datapath instead of decoding once, loop and pingpong policy on
-- every frame.
local advance_frame_once<const> = function(program, self, owner)
	local previous_frame<const> = self.head
	local previous_time_ms<const> = self.position_ms
	local current_frame<const> = previous_frame + 1
	local last_frame<const> = self.last_frame
	if current_frame > last_frame then
		local duration_ms<const> = self.duration_ms
		self.head = last_frame
		self.position_ms = duration_ms
		self.ended = true
		self.direction = 1
		local time_ms
		local flags
		if previous_frame == timelinestart_index then
			time_ms = 0
			flags = initial_flag
		else
			time_ms = duration_ms
			if previous_frame ~= last_frame then
				flags = sample_flag
			else
				flags = boundary_none
			end
		end
		program.evaluate_play(
			self,
			owner,
			previous_frame,
			last_frame,
			previous_time_ms,
			time_ms,
			1,
			flags
		)
		return true
	end
	local time_ms
	local flags
	if previous_frame == timelinestart_index then
		time_ms = 0
		flags = sample_flag | initial_flag
	else
		time_ms = previous_time_ms + program.frame_duration
		flags = sample_flag
	end
	self.head = current_frame
	self.position_ms = time_ms
	program.evaluate_play(
		self,
		owner,
		previous_frame,
		current_frame,
		previous_time_ms,
		time_ms,
		1,
		flags
	)
end

local advance_frame_loop<const> = function(program, self, owner)
	local previous_frame<const> = self.head
	local previous_time_ms<const> = self.position_ms
	local current_frame<const> = previous_frame + 1
	if current_frame > self.last_frame then
		self.head = 0
		self.position_ms = 0
		self.direction = 1
		self.wrapped = true
		local flags = sample_flag | wrapped_flag | boundary_loop
		if previous_frame == timelinestart_index then
			flags = flags | initial_flag
		end
		program.evaluate_play(
			self,
			owner,
			previous_frame,
			0,
			previous_time_ms,
			0,
			1,
			flags
		)
		return
	end
	local time_ms
	local flags
	if previous_frame == timelinestart_index then
		time_ms = 0
		flags = sample_flag | initial_flag
	else
		time_ms = previous_time_ms + program.frame_duration
		flags = sample_flag
	end
	self.head = current_frame
	self.position_ms = time_ms
	program.evaluate_play(
		self,
		owner,
		previous_frame,
		current_frame,
		previous_time_ms,
		time_ms,
		1,
		flags
	)
end

local advance_frame_pingpong<const> = function(program, self, owner)
	local previous_frame<const> = self.head
	local previous_time_ms<const> = self.position_ms
	local direction<const> = self.direction
	local last_frame<const> = self.last_frame
	if previous_frame == timelinestart_index then
		local current_frame = 0
		local flags = sample_flag | initial_flag
		if current_frame > last_frame then
			current_frame = last_frame
			flags = initial_flag | boundary_turn
			if current_frame ~= previous_frame then
				flags = flags | sample_flag
			end
			if current_frame > 0 then
				self.direction = -1
			end
		end
		self.head = current_frame
		self.position_ms = 0
		program.evaluate_play(
			self,
			owner,
			previous_frame,
			current_frame,
			previous_time_ms,
			0,
			direction,
			flags
		)
		return
	end
	local current_frame = previous_frame + direction
	local time_ms
	local flags
	if current_frame < 0 then
		current_frame = 0
		self.direction = 1
		flags = sample_flag | boundary_turn
		time_ms = previous_time_ms
	elseif current_frame > last_frame then
		current_frame = last_frame
		flags = boundary_turn
		if current_frame ~= previous_frame then
			time_ms = previous_time_ms + direction * program.frame_duration
			flags = flags | sample_flag
		else
			time_ms = previous_time_ms
		end
		if current_frame > 0 then
			self.direction = -1
		end
	else
		time_ms = previous_time_ms + direction * program.frame_duration
		flags = sample_flag
	end
	self.head = current_frame
	self.position_ms = time_ms
	program.evaluate_play(
		self,
		owner,
		previous_frame,
		current_frame,
		previous_time_ms,
		time_ms,
		direction,
		flags
	)
end

return {
	[timeline_playback.mode.once] = advance_frame_once,
	[timeline_playback.mode.loop] = advance_frame_loop,
	[timeline_playback.mode.pingpong] = advance_frame_pingpong,
}

local pose<const> = require('actors/footballer/contact_pose')
local grapples<const> = require('content/grapples')
local moves<const> = require('content/contact_poses')
local contact<const> = require('rules/contact')
local cues<const> = require('audio/field_cues')
local sound<const> = require('game/sound')
local geo<const> = require('game/geometry')
local s16<const> = require('game/words').signed16

-- A counter-tackle can interrupt the slide that just won possession.
-- That action never resumes, even when it had not issued its first pose.
local interrupt<const> = function(self,challenger)
	self.attacker = challenger
	if self.footwork.active_frame_work or self.attack.active_frame_work or self.positioning.active_frame_work then self.state_machines:dispatch('interrupted') end
	self.duel:transition_to('/victim')
	self.action=0
	self.kick_graphic=0;self.pose_stride=8;self.draw_z=0
end

local hit<const> = function(self,challenger,effect)
	interrupt(self,challenger)
	if effect&contact.keep_facing==0 then
		self.facing=(challenger.facing+128)&255
		self.target=self.facing
	end
	self.hit_flags=effect&contact.kind_mask
end

-- The effect is pending until the victim's own slot. In particular a
-- captain's sweep compares headings here, not on the attacker's turn.
local react<const> = function(self)
	if self.held_by then return end
	local match<const> = self.scene.members.match
	local effect<const> = self.hit_flags
	if effect==contact.captain_sweep then
		sound.play(cues.sweep)
		self.face='hit'
		local heading<const> = self.attacker.facing
		self.hit_heading=heading
		if (self.facing-heading+64)&128~=0 then
			self.facing,self.hit_speed=(heading+128)&255,48
			return '/victim/sweep_air'
		end
		self.facing,self.hit_speed=heading,112
		return '/victim/sweep_skid'
	end
	if effect==contact.knockdown then
		match.ball:drop(match.owner,self)
		sound.play(cues.body_hit)
		self.face='knockdown'
		return '/victim/knockdown'
	end
	sound.play(cues.body_hit)
	self.face='hit'
	if effect==contact.knock_back then
		match.ball:drop(match.owner,self)
		self.facing=(self.target+64)&128
		self.target=self.facing
		self.hit_direction=self.facing==0 and -1 or 1
		return '/victim/knocked_back'
	end

	-- Both releases are judged before the first displacement.
	match.referee:judge_contact(self.attacker,self)
	local direction<const> = self.facing==0 and 1 or -1
	self.hit_direction=direction
	if effect==contact.shoved then
		self.x=s16(self.x+direction*96)
		return '/victim/stagger'
	end
	self.release_y=self.y
	return direction>0 and '/victim/thrown_east' or '/victim/thrown_west'
end

local recover<const> = function(self)
	if self.hit_flags==contact.shoved then
		self.hit_flags=0
	else
		self.pursuing=false
	end
	self.action, self.face = 0, 'idle'
	self.target,self.z=self.facing,0
	return '/ready'
end

local sweep_step<const> = function(self, frame)
	self.action = frame
	local dx<const>,dy<const> = geo.vector(self.hit_heading,self.hit_speed)
	self.x=s16(self.x+dx//0x20000)
	self.y=s16(self.y+dy//0x20000)
end

local skid<const> = function(self, frame)
	sweep_step(self, frame)
	self.hit_speed=math.max(0,self.hit_speed-4)
end

-- Only the projection moves before landing. The last horizontal increment
-- belongs to the landing turn, which has no flight sample of its own.
local thrown<const> = function(self,pose,tick)
	self.air_x=self.x+self.hit_direction*(128+8*(tick+1))
	self.kick_graphic=pose
end

local knocked_back<const> = function(self,pose,tick)
	local sign<const> = self.hit_direction
	self.air_x=s16(self.x+sign*32*(tick+1))
	self.kick_graphic=pose+(sign<0 and 8 or 0)
end

local land<const> = function(self)
	local match<const> = self.scene.members.match
	if self.hit_flags==contact.thrown then
		sound.play(cues.body_lands) -- CA78 precedes the separate C51A cue
		self.x=self.air_x+self.hit_direction*(8+128)
		self.y,self.facing=self.release_y,self.facing~128
	else
		self.x=s16(self.air_x+self.hit_direction*32)
	end
	sound.play(cues.body_lands)
	self.air_x,self.draw_z=nil,0
	match.referee:judge_contact(self.attacker,self)
	return '/victim/prone'
end

local stagger<const> = function(self, frame)
	self.kick_graphic = self.hit_direction > 0 and frame.east or frame.west
end

local rise<const> = function(self, offset)
	local base<const> = self.hit_direction > 0 and moves.knocked_down_east or moves.knocked_down_west
	self.kick_graphic = base + offset
end

local states<const> = function()
	local recovery<const> = {{ hold = moves.prone_ticks, value = 0 }}
	for i = 1, moves.rise_frames do recovery[i + 1] = { hold = moves.rise_ticks, value = i } end
	local shove<const> = {{ hold = grapples.shove_stagger_ticks,
		value = { east = grapples.east.lunge.shoved, west = grapples.west.lunge.shoved } }}
	return {
		pending = { update = react },
		knockdown = {
			update = pose.advance,
			timelines = { contact = { def = pose.definition(moves.knockdown), on_finished = '/victim/get_up' } },
		},
		get_up = {
			update = pose.advance,
			timelines = { contact = { def = pose.definition(moves.get_up), on_finished = recover } },
		},
		sweep_air = {
			update = pose.advance,
			timelines = { contact = { def = pose.definition(moves.sweep_air, sweep_step, moves.leap_arc), on_finished = '/victim/sweep_landed' } },
		},
		sweep_landed = {
			entering_state = function(self) self.draw_z = 0 end,
			update = pose.advance,
			timelines = { contact = { def = pose.definition(moves.sweep_landed, skid), on_finished = '/victim/skid_recovery' } },
		},
		sweep_skid = {
			update = pose.advance,
			timelines = { contact = { def = pose.definition(moves.sweep_skid, skid), on_finished = '/victim/skid_recovery' } },
		},
		skid_recovery = {
			update = pose.advance,
			timelines = { contact = { def = pose.definition(moves.skid_recovery), on_finished = recover } },
		},
		stagger = {
			update = pose.advance,
			timelines = {
				contact = {
					def = pose.definition(shove, stagger),
					on_finished = function(self)
						self.x = s16(self.x + self.hit_direction * 128)
						self.kick_graphic = 0
						return '/victim/get_up'
					end,
				},
			},
		},
		thrown_east = {
			update = pose.advance,
			timelines = { contact = { def = pose.definition(grapples.east.throw.airborne, thrown, moves.throw_arc), on_finished = land } },
		},
		thrown_west = {
			update = pose.advance,
			timelines = { contact = { def = pose.definition(grapples.west.throw.airborne, thrown, moves.throw_arc), on_finished = land } },
		},
		knocked_back = {
			update = pose.advance,
			timelines = { contact = { def = pose.definition(moves.knocked_back, knocked_back, moves.knock_arc), on_finished = land } },
		},
		prone = {
			update = pose.advance,
			timelines = {
				contact = {
					def = pose.definition(recovery, rise),
					on_finished = function(self)
						self.target, self.face = self.facing, 'idle'
						self.z, self.hit_flags = 0, 0
						return '/ready'
					end,
				},
			},
		},
	}
end

return { interrupt = interrupt, hit = hit, states = states }

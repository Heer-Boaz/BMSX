local settle<const> = require('game/formation').settle
local weight<const> = require('rules/highlights')
local assistance<const> = require('actors/footballer/assistance')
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
	self.slide_threat = 0
	self.attacker = challenger
	if self.footwork.active_frame_work or self.attack.active_frame_work or self.positioning.active_frame_work then self.state_machines:dispatch('interrupted') end
	self.duel:transition_to('/victim')
	self.action=0
	self.kick_graphic=0;self.pose_stride=8;self.draw_z,self.shadowless=0,false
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
	-- BF0C → 2400C → 9D9E resumes the field task without a fall,
	-- impact highlight or the stamina cost of getting back up.
	if self.held_by then return end
	local effect = self.hit_flags
	if effect==contact.dispossessed then
		self.z,self.boost,self.pursuing=0,0,false
		return '/ready'
	end
	local match<const> = self.scene.members.match
	-- BF50: only reactions that call C6B0 mark the replay. A grip
	-- suspends the victim until release; C028 and C646 skip the mark.
	if effect~=contact.captain_sweep and effect~=contact.knockdown
		and (self.screen_x+144)&65535<288 and self.screen_y&65535<208 then
		match.highlight=weight.impact
	end
	if effect==contact.flying_boot then
		match.ball:drop(match.owner,self)
		self:emit('boot_reaction')
		self.facing,self.target,self.face=192,192,'hit'
		return '/victim/boot_stagger'
	end
	if effect==contact.captain_sweep then
		self:emit('sweep_hit')
		self.face='hit'
		match.ball:drop(match.owner,self)
		local heading<const> = self.attacker.facing
		self.hit_heading=heading
		if (self.facing-heading+64)&128~=0 then
			self.facing,self.hit_speed=(heading+128)&255,48
			return '/victim/sweep_air'
		end
		self.facing,self.hit_speed=heading,112
		return '/victim/sweep_skid'
	end
	if effect==contact.trip then
		sound.play(cues.body_hit)
		match.referee:judge_contact(self.attacker,self)
		match.ball:drop(match.owner,self)
		if self.command&15~=15 then
			local dx<const>,dy<const> = geo.vector(self.facing,48)
			self.leap_dx,self.leap_dy=dx//0x20000,dy//0x20000
			return '/victim/tripping'
		end
		-- C5D6 rejoins C646 for a stationary opponent.
		effect=contact.knockdown
	elseif effect==contact.bounce then
		self.face='hit'
		match.referee:judge_contact(self.attacker,self)
		match.ball:drop(match.owner,self)
		self:face_sideways()
		self.bounces=3
		return '/victim/bounce_start'
	elseif effect==contact.pinned then
		self.face='knockdown'
		match.referee:judge_contact(self.attacker,self)
		sound.play(cues.pin)
		return '/victim/pinned'
	elseif effect==contact.wrenched or effect==contact.lifted then
		self.face='hit'
		if effect==contact.lifted then sound.play(cues.lift_landing) end
		match.referee:judge_contact(self.attacker,self)
		self:face_sideways()
		self.hit_direction=self.facing==0 and -1 or 1
		self.hit_speed=effect==contact.lifted and 48 or 40
		return effect==contact.lifted and '/victim/lifted' or '/victim/wrenched'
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
		self:face_sideways()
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
	-- C472: the first push changes the field position before CA18
	-- starts projecting the flight. The second push is on landing.
	self.x=s16(self.x+direction*128)
	self.release_y=self.y
	return direction>0 and '/victim/thrown_east' or '/victim/thrown_west'
end

local recover<const> = function(self)
	self:spend_stamina(32) -- C674, after the last recovery pose
	if self.place==0 and self.scene.members.match.set_piece then settle(self) end
	if self.hit_flags~=contact.shoved then self.pursuing=false end
	self.action = 0
	self:reset_face()
	-- C684 resumes at 9D9E: a recovered player loses the pre-hit boost.
	self.target,self.z,self.boost=self.facing,0,0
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
local thrown<const> = function(self,frame,tick)
	self.air_x=s16(self.x+self.hit_direction*8*(tick+1))
	self.shadowless=not frame.shadow
	self.kick_graphic=frame.pose
end

local knocked_back<const> = function(self,pose,tick)
	local sign<const> = self.hit_direction
	self.air_x=s16(self.x+sign*32*(tick+1))
	self.shadow_y=self.y -- C500 draws the shadow even at zero height.
	self.kick_graphic=pose+(sign<0 and 8 or 0)
end

local land<const> = function(self)
	local match<const> = self.scene.members.match
	if self.hit_flags==contact.thrown then
		sound.play(cues.body_lands) -- CA78 precedes the separate C51A cue
		self.x=s16(self.air_x+self.hit_direction*(8+128))
		self.shadowless=false
		self.y,self.facing=self.release_y,self.facing~128
	else
		self.x=s16(self.air_x+self.hit_direction*32)
	end
	sound.play(cues.body_lands)
	self.air_x,self.shadow_y,self.draw_z=nil,nil,0
	if match.referee:judge_contact(self.attacker,self) then
		match.set_piece.patient=self
		return '/victim/injured'
	end
	return '/victim/prone'
end

local stagger<const> = function(self, frame)
	self.kick_graphic = self.hit_direction > 0 and frame.east or frame.west
end

local rise<const> = function(self, offset)
	local base<const> = self.hit_direction > 0 and moves.knocked_down_east or moves.knocked_down_west
	self.kick_graphic = base + offset
end

-- CC2E moves the projected sprite while the player's field record
-- remains at the release point. Speed falls by four each sample.
local back_pose<const> = function(self,graphic)
	self.kick_graphic=graphic+(self.hit_direction<0 and 8 or 0)
end

local slide_back<const> = function(self,graphic,tick)
	if tick==0 then self.air_x=self.x end
	self.air_x=s16(self.air_x+self.hit_direction*self.hit_speed)
	self.hit_speed=math.max(0,self.hit_speed-4)
	back_pose(self,graphic)
end

local finish_slide<const> = function(self)
	self.x,self.air_x=self.air_x,nil
	if self.hit_flags==contact.lifted then return '/victim/lift_recovery' end
	return recover(self)
end

local stand_again<const> = function(self)
	if self.hit_flags==contact.pinned then self.x=s16(self.x+self.hit_direction*160) end
	return recover(self)
end

local pin_pose<const> = function(self,graphic)
	self.kick_graphic=graphic+(self.hit_direction<0 and 3 or 0)
end

local boot_pose<const> = function(self,graphic)
	self.kick_graphic=graphic
end

local bounce_pose<const> = function(self,graphic)
	self.kick_graphic=graphic+(self.facing==0 and 0 or 7)
end

local bounce_landed<const> = function(self)
	sound.play(cues.body_lands)
	self.draw_z=0
	self.bounces=self.bounces-1
	if self.bounces~=0 then return '/victim/bounce_air' end
	assistance.summon(self)
	sound.play(cues.body_hit)
	return '/victim/bounce_end'
end

-- C5DA–C636: the body and its shadow travel together. The field
-- record stays at the contact point until the first negative height.
local trip_step<const> = function(self,graphic,tick)
	self.action=graphic
	self.air_x=s16(self.x+self.leap_dx*(tick+1))
	self.air_y=s16(self.y+self.leap_dy*(tick+1))
	self.shadow_y=self.air_y
end

local trip_landed<const> = function(self)
	self.x,self.y=s16(self.air_x+self.leap_dx),s16(self.air_y+self.leap_dy)
	self.air_x,self.air_y,self.shadow_y,self.draw_z=nil,nil,nil,0
	return '/victim/trip_landing'
end

local states<const> = function()
	local recovery<const> = {{ hold = moves.prone_ticks, value = 0 }}
	for i = 1, moves.rise_frames do recovery[i + 1] = { hold = moves.rise_ticks, value = i } end
	local shove<const> = {{ hold = grapples.shove_stagger_ticks,
		value = { east = grapples.east.lunge.shoved, west = grapples.west.lunge.shoved } }}
	return {
		pending = { update = react },
		boot_stagger = {
			update = pose.advance,
			timelines = { contact = { def = pose.definition(moves.boot_stagger,boot_pose), on_finished = '/victim/boot_hop' } },
		},
		boot_hop = {
			update = pose.advance,
			timelines = { contact = { def = pose.definition(moves.boot_hop,boot_pose,moves.boot_arc), on_finished = '/victim/boot_landing' } },
		},
		boot_landing = {
			entering_state = function(self) self.draw_z=0; self:emit('boot_landing') end,
			update = pose.advance,
			exiting_state = function(self) self.kick_graphic=0 end,
			timelines = { contact = { def = pose.definition(moves.boot_landing,boot_pose), on_finished = stand_again } },
		},
		tripping = {
			update = pose.advance,
			timelines = { contact = { def = pose.definition(moves.trip_air, trip_step, moves.trip_arc), on_finished = trip_landed } },
		},
		trip_landing = {
			update = pose.advance,
			timelines = { contact = { def = pose.definition(moves.trip_landing), on_finished = '/victim/get_up' } },
		},
		bounce_start = {
			update = pose.advance,
			timelines = { contact = { def = pose.definition(moves.bounce_start,bounce_pose), on_finished = '/victim/bounce_air' } },
		},
		bounce_air = {
			entering_state = function() sound.play(cues.bounce) end,
			update = pose.advance,
			timelines = { contact = { def = pose.definition(moves.bounce_air,bounce_pose,moves.bounce_arc), on_finished = '/victim/bounce_landed' } },
		},
		bounce_landed = { entering_state = bounce_landed },
		bounce_end = {
			update = pose.advance,
			exiting_state = function(self) self.kick_graphic=0 end,
			timelines = { contact = { def = pose.definition(moves.bounce_end,bounce_pose), on_finished = '/victim/get_up' } },
		},
		pinned = {
			update = pose.advance,
			timelines = { contact = { def = pose.definition(moves.pinned,pin_pose), on_finished = stand_again } },
		},
		wrenched = {
			update = pose.advance,
			timelines = { contact = { def = pose.definition(moves.wrenched,slide_back), on_finished = finish_slide } },
		},
		lifted = {
			update = pose.advance,
			timelines = { contact = { def = pose.definition(moves.lifted,slide_back), on_finished = finish_slide } },
		},
		lift_recovery = {
			update = pose.advance,
			timelines = { contact = { def = pose.definition(moves.lift_recovery,back_pose), on_finished = stand_again } },
		},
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
			-- CB8C: only the airborne reaction has a landing impact.
			entering_state = function(self) self.draw_z=0; self:emit('sweep_landing') end,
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
		injured = {
			entering_state = function(self) rise(self,0) end,
			on = { carried_off = '/ready' },
			exiting_state = function(self)
				self.held_by=nil
				self:reset_face()
			end,
		},
		prone = {
			-- C576: a goal skips the remaining ground wait, not the rise.
			update = function(self)
				if self.scene.members.match:has_tag('goal_break') and self.timelines:get('contact').head<moves.prone_ticks then
					self.timelines:seek('contact',moves.prone_ticks)
				else
					self.timelines:advance('contact')
				end
			end,
			timelines = { contact = { def = pose.definition(recovery, rise), on_finished = recover } },
		},
	}
end

return { interrupt = interrupt, hit = hit, states = states }

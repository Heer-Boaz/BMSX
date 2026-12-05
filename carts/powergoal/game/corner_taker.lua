local data<const> = require('game/rom_data')
local ball<const> = require('game/ball')
local geom<const> = require('game/geometry')
local field<const> = require('game/field')
local aim<const> = require('game/aim')
local sound<const> = require('audio/match').request
local random<const> = require('game/random').advance
local s16<const> = require('game/words').signed16
local corner_angles<const>: *u16 = data.corner_angles
local directions<const>: *u16 = data.restart_directions
local speeds<const>: *u16 = data.corner_speeds
local power1<const>: *u16 = data.corner_power1
local power2<const>: *u16 = data.corner_power2
local power3<const>: *u16 = data.corner_power3
local sequence<const>: *u16 = data.corner_sequence
local kick_base<const>: *u16 = data.corner_base
local walks<const>: *u16 = data.restart_walk_base
local sidewalks<const>: *u16 = data.restart_side_base
local idle_base<const>: *u16 = data.idle_base
local shift_base<const>: *u16 = data.idle_shift_base

-- 10d7c/10d24: same phase as actor+58. Sidestep moves AROUND the
-- stationary ball, not along the direction the player's body is facing.
local walk<const> = function(a,side_step)
	local bases<const>: *u16 = side_step and sidewalks or walks
	a.walk=(a.walk+(a.speed >> 3)) & 0xffff
	if a.walk>=0x50 then a.walk=0 end
	a.graphic=bases[(a.flags & 0x20)~=0 and 3 or 0]+(a.walk & 0xf8)+(((a.facing+16) & 255) >> 5)
	a.moved_speed=a.speed
end
-- 15510: independent of the +ac/ad near-ball idle animation.
local idle<const> = function(a)
	a.speed,a.moved_speed=0,0
	local base=idle_base[0]
	if s16(a.rest)<0xe0 then
		a.rest=((a.rest & 0x7fff)+1) & 0xffff
		if s16(a.rest)<0x160 then a.rest=a.rest | 0x8000 end
		if a.shift_wait==0 then a.shift_wait,a.shift_pose=18,(a.shift_pose+8) & 8
		else a.shift_wait=a.shift_wait-1 end
		base=shift_base[0]+a.shift_pose
	elseif s16(a.rest)<=0x180 then a.rest=a.rest+1 end
	a.graphic=base+geom.octant(a.facing)
end

local advance<const> = function(m,a,keys,previous)
	local b<const>,g<const> = m.ball,m.aim
	local human<const> = m.teams[a.side].human
	local released<const> = previous & ~keys & 48
	local pc=a.action
	if pc==0xe810 then
		a.flags,a.pending=a.flags | 0xc000,a.pending & 0xfffe
		if m.corner_announcement~=0 then return end
		m.corner_announcement,m.banner_start=a.side==1 and -11 or 11,m.tick
		a.flags=a.flags & 0xbfff
		b.flags,b.x,b.y,b.z,b.speed,b.vz=b.flags | 0x800,m.spot_x,m.spot_y,0,0,0
		a.look=corner_angles[m.corner_quadrant]
		local dx<const>,dy<const> = geom.vector(a.look+128,128)
		a.approach_x,a.approach_y=(m.spot_x+dx) & 0xffff,(m.spot_y+dy) & 0xffff
		a.speed,pc=16,0x10ae6
	end
	if pc==0x10ae6 or pc==0x10afe then
		local dir<const>,d<const> = geom.keeper_polar(a.approach_x-a.x,a.approach_y-a.y)
		if pc==0x10ae6 then a.facing=dir end
		a.heading=dir
		local n<const> = (a.speed+1) & 0xffff
		local half<const> = n >> 1
		local stop<const> = (((n & 0xff00) | ((n+1) & 255))*half+((n & 1)~=0 and half+1 or 0)) & 0xffff
		if s16(d)>s16(stop) then a.speed=math.min(32,s16(a.speed+1)) & 0xffff
		else a.speed=math.max(16,s16(a.speed-1)) & 0xffff end
		if s16(d)>32 then field.displace(a); walk(a,false); a.action=0x10afe; return end
		a.x,a.y,a.speed,a.moved_speed=a.approach_x,a.approach_y,0,0
		m.corner_focus=nil
		ball.claim(b,a)
		b.flags=b.flags | 0x800
		a.facing=a.facing & 0xfc
		g.angle,a.aim_time=a.look,human and 180 or 60
		pc=0xe8da
	end
	if pc==0xe8da then
		if m.corner_announcement~=0 then
			local delta<const> = (a.look-a.facing) & 255
			if delta~=0 then a.facing=(a.facing+(delta<128 and 4 or -4)) & 255; a.heading=a.facing end
			idle(a); a.action=pc; return
		end
		aim.start(g,m.spot_x,m.spot_y,g.angle,a.aim_time)
		a.charging=0
		if not human then
			a.look,a.cross_distance=ball.release_target(m,a)
			a.look=a.look & 0xfe
		end
		pc=0xe908
	end
	if pc==0xe9e6 then
		pc=0xe908
		if not g.growing then
			local before<const> = a.aim_time
			a.aim_time=(before-1) & 0xffff
			if before==0 and human then
				a.charging,a.power_ticks,g.tracking,a.kick_mode=255,0,false,1
				a.corner_seq,pc=23,0xea58
			end
		end
	end
	if pc==0xe908 then
		local mode<const> = (keys >> 4) & 3
		if human and mode~=0 then
			a.kick_mode=mode; idle(a); a.action=0xea18; return
		end
		local to<const> = human and directions[(~keys) & 15] or a.look
		local turn=0
		if s16(to)>=0 then
			local delta<const> = (to-g.angle) & 255
			if delta~=0 then turn=delta<128 and 1 or -1 end
			g.angle=(g.angle+turn) & 255
			if not human and s16(a.aim_time)<=0 and turn==0 then
				g.tracking,a.charging,a.kick_mode,a.corner_seq,pc=false,255,2,0,0xea58
			else
				local relative<const> = ((g.angle-a.look+128) & 255)-128
				if relative~=-128 and (relative>31 or relative< -31) then
					g.angle=(a.look+(relative<0 and -31 or 31)) & 255; turn=0
				end
			end
		end
		if pc==0xe908 then
			a.facing=g.angle
			if turn~=0 then
				a.facing=(a.facing+(turn<0 and 64 or -64)) & 255
				local dx<const>,dy<const> = geom.vector(g.angle+128,128)
				a.x,a.y,a.speed=(m.spot_x+dx) & 0xffff,(m.spot_y+dy) & 0xffff,16
				walk(a,true)
			else idle(a) end
			a.action=0xe9e6; return
		end
	end
	if pc==0xea18 then
		a.charging,a.power_ticks,g.tracking=(a.charging+1) & 255,0,false
		pc=0xea28
	elseif pc==0xea3c then
		a.power_ticks=(a.power_ticks+1) & 255
		if a.power_ticks>5 then a.power_ticks,a.corner_seq,pc=a.power_ticks-5,0,0xea58
		else pc=0xea28 end
	end
	if pc==0xea28 then
		if released==0 then idle(a); a.action=0xea3c; return end
		a.charging,a.power_ticks,a.corner_seq,pc=(-a.charging) & 255,0,23,0xea58
	end
	if pc==0xea58 then
		a.speed,a.facing,a.heading,a.look=4,g.angle,g.angle,g.angle
		a.remaining=sequence[a.corner_seq]
		a.corner_seq=a.corner_seq+1
	end
	-- ea7e: SUBQ.W/BGT tests the signed pre-decrement value; the first
	-- negative duration marks the release and its low byte is the duration.
	if a.charging>0 and a.charging<128 then
		if released~=0 then a.charging=(-a.charging) & 255 end
		a.power_ticks=math.min(30,a.power_ticks+1)
	end
	local keep<const> = s16(a.remaining)>1
	a.remaining=(a.remaining-1) & 0xffff
	if not keep then
		a.corner_seq=a.corner_seq+2
		a.remaining=sequence[a.corner_seq-1]
		if a.remaining==0 then
			a.flags,a.facing,a.heading,a.speed=a.flags & 0xdfff,a.look,a.look,0
			a.action=0x14ba8; return
		end
		if s16(a.remaining)<0 then
			a.remaining=(((a.remaining & 255) ~ 128)-128) & 0xffff
			b.flags,a.pending,m.phase=b.flags & 0xf7ff,a.pending & 0xfffe,'play'
			local mode<const> = a.kick_mode
			local speed<const> = speeds[mode]
			if human then
				local powers<const>: *u16 = mode==1 and power1 or (mode==2 and power2 or power3)
				a.cross_distance=powers[a.power_ticks]
			end
			local curve=0
			if not human then
				if (m.rng & 0x8000)==0 then curve=(random(m) & 0x8000)~=0 and 255 or 1 end
			else
				local dir<const> = directions[(~previous) & 15]
				if s16(dir)>=0 then
					local diff<const> = ((dir-g.angle+128) & 255)-128
					if diff~=0 and diff>=-96 and diff<=96 then curve=diff<0 and 255 or 1 end
				end
			end
			a.flags=a.flags | 0x2000
			sound(m,s16(a.cross_distance)>0x800 and 0x60 or 0x52)
			ball.pass(m,a,g.angle,a.cross_distance,speed,curve,false)
		end
	end
	field.displace(a)
	a.graphic=kick_base[0]+sequence[a.corner_seq]+(((a.facing+16) & 255) >> 5)
	a.action=0xea7e
end

return {advance=advance}

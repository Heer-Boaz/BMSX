local pose<const> = require('game/keeper_pose')
local contact<const> = require('game/keeper_contact')
local plan<const> = require('game/keeper_plan')
local save<const> = require('game/keeper_save')
local held<const> = require('game/keeper_hold')
local field<const> = require('game/keeper_field')
local geom<const> = require('game/geometry')
local claim<const> = require('game/ball').claim
local s16<const> = require('game/words').signed16
local stats<const>: *u16 = require('game/rom_data').keeper_stats

-- 1bf86. The independently scheduled keeper has 58 bytes of private F3
-- context. In the cartridge these latches belong to the same live actor,
-- not to the team's field-player AI or a second ball/restart controller.
local reset<const> = function(k)
	k.action,k.dir,k.timer,k.wait_ticks,k.loft_ticks,k.jump=0x1bf86,geom.octant(k.facing),0,0,0,0
	k.delay,k.previous,k.walking,k.low,k.forced,k.force_ready,k.lofted=0,false,false,false,false,false,false
	k.face_ball,k.release_distance,k.mode,k.draw_count=0,0x1200,0,0
	pose.reset(k); pose.body(k,0x218ac,true)
end

local advance<const> = function(m,k,keys)
	local pc=k.action
	local b<const> = m.ball
	k.draw_count=0
	-- 1be94: outer task copies the facing word before dispatch, not after.
	k.heading=k.facing
	if pc>=0x1c370 and pc<=0x1cfd4 then save.advance(m,k); return end
	if pc>=0x1d85e and pc<=0x1dcce then field.challenge(m,k); return end
	if (pc>=0x1e364 and pc<=0x1e5ac) or pc>=0x1ec8c then field.approach(m,k,keys); return end
	if pc>=0x1e600 and pc<=0x1ec0e then held.advance(m,k,keys); return end
	if pc==0x1dd96 then pose.reset(k); pc=0x1dda0 end
	if pc==0x1dda0 then
		k.facing=k.side==1 and 0 or 128; k.dir=geom.octant(k.facing)
		k.action=pose.body(k,k.side==1 and 0x21e94 or 0x21eb4,true) and 0x1bf86 or pc; return
	end
	if pc==0x1de34 or pc==0x1e18e or pc==0x1e006 or pc==0x1bf86 then
		pose.reset(k); k.flags=k.flags & 0x5fff
		if pc==0x1bf86 then
			if m.teams[k.side].human then k.run,k.dive_speed,k.reception,k.catch_skill=26,31,88,72
			else
				local n<const> = (m.difficulty & 31)*4
				k.run,k.dive_speed,k.reception,k.catch_skill=stats[n],stats[n+1],stats[n+2] & 255,stats[n+3] & 255
			end
			if m.phase=='play' then k.delay=0 end
			k.walking=false; pc=0x1bfa8
		elseif pc==0x1de34 then pc=0x1de46
		elseif pc==0x1e006 then pc=0x1e018 else pc=0x1e1a0 end
	end
	local after<const>,reject<const>,returning<const> = pc==0x1de46,pc==0x1e018,pc==0x1e1a0
	k.dir=geom.octant(after and k.facing or k.ball_angle)
	pose.body(k,after and 0x21930 or (reject and 0x21894 or (k.walking and 0x218dc or 0x218ac)),true)
	if contact.test(m,k,false) then claim(b,k) end
	if k.clearance then k.action=0x1dd96; return end
	local normal<const> = pc==0x1bfa8
	local magnitude<const> = math.abs(s16(b.x))
	local tracking=normal and (b.x >> 8)~=0 and ((s16(b.x)<0)~=(k.side==1))
	if normal and not tracking and m.phase=='play' and k.delay~=0 then k.delay=k.delay-1; tracking=true end
	if reject and (b.flags & 0x1000)~=0 and (magnitude<0x1400 or magnitude>0x1c00) then k.action=pc; return end
	if not tracking and (b.flags & 0x1000)~=0 and magnitude<=0x1c00 then
		plan.shot(k,b)
		if k.mode~=0x48 then k.action=0x1c370; return end
		if normal or reject then k.action=reject and pc or 0x1e006; return end
		tracking=returning
	end
	local pass<const> = (b.flags & 0x2000)~=0
	if not tracking and pass and not after then
		k.loft_x,k.loft_y=plan.loft(k,b)
		if normal and k.mode==0xff then k.action=0x1e18e; return end
		if k.mode>=16 and k.mode<128 and (normal or magnitude<=0x1c00) then
			plan.loft_intercept(k,b); k.action=0x1c370; return
		end
		if normal then
			local _<const>,d<const> = geom.keeper_polar(k.loft_x-k.x,k.loft_y-k.y)
			local ticks<const> = k.loft_ticks-(k.mode==2 and 12 or 0)
			k.action=d>((s16(k.run)*s16(ticks)) & 0xffff) and 0x1e18e or 0x1e364; return
		end
	end
	if (k.flags & 64)~=0 and not tracking then
		if normal then contact.hold_match(m,k); k.action=0x1e600 else k.action=0x1d914 end
		return
	end
	if returning and not pass and not tracking then k.action=0x1bf86; return end
	if not tracking and m.phase=='play' then
		local standing<const> = (b.flags & 0x8000)==0 and b.speed==0
		local area=plan.near(b.x,b.y)
		if standing and normal then area=contact.allowed(m,k,b.x,b.y) end
		if area then
			if normal then
				local _<const>,d<const> = geom.keeper_polar(b.x-k.x,b.y-k.y)
				if s16(d)<=0x600 then
					if (b.flags & 0x8000)==0 then k.action=0x1d85e; return end
					if b.owner.side~=k.side then
						local _<const>,owner_d<const> = geom.keeper_polar(b.owner.x-k.x,b.owner.y-k.y)
						if m.teams[k.side].human or s16(owner_d)<=0x180 then k.action=0x1daac; return end
					end
				end
			elseif pass and s16(b.speed)<32 and s16(b.flight)<0 then
				local _<const>,d<const> = geom.keeper_polar(b.x-k.x,b.y-k.y)
				if s16(d)<=0x600 then k.action=0x1d85e; return end
			elseif after and not pass and ((b.flags & 0x8000)==0 or b.owner.side~=k.side) then k.action=0x1d85e; return end
		end
	end
	if reject then k.action=(pass or m.phase=='goal') and pc or 0x1bf86
		return
	end
	local x,y=b.x,b.y
	if returning or (after and pass) then x,y=b.target_x,b.target_y
	elseif normal and (b.flags & 0x8000)~=0 then x,y=b.owner.x,b.owner.y end
	x,y=plan.target(k,x,y)
	local a<const>,d<const> = geom.keeper_polar(x-k.x,y-k.y)
	if after then
		k.facing=a
		if s16(d)>64 then contact.move(k,a,k.dive_speed); k.action=pc else k.action=0x1bf86 end
		return
	end
	if returning then
		k.walking=d>=64
	elseif d>256 then k.walking=true elseif d<32 then k.walking=false; k.moved_speed=0 end
	if k.walking then contact.move(k,a,k.run) elseif returning then k.moved_speed=0 end
	if k.previous~=k.walking then pose.reset(k) end
	k.previous,k.action=k.walking,pc
end
return {reset=reset,advance=advance}

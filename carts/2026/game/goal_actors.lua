local lead<const> = require('game/celebration_lead')
local actor<const> = require('game/celebration_performer')
local routines<const> = require('rules/celebration')
local clips<const> = require('content/celebrations')
local kit<const> = require('content/footballer_poses')
local geo<const> = require('game/geometry')
local rng<const> = require('game/random').advance
local s16<const> = require('game/words').signed16
local jitter<const>: *u16 = clips.pace_variation
local quartet<const>: *u16 = clips.quartet_xy
local cosine<const>: *u16 = geo.cosine

-- 252d4 / 25336: runners orbit the group. The tangent is sampled
-- around each player's own mark, but the radius follows the group.
local orbit_step
local orbit_arrival<const> = function(player,match,part)
	if match.restart.active then orbit_step(player,match,part)
	else actor.return_home(player,match,part) end
end

orbit_step=function(player,match,part)
	local group<const> = match.restart
	local h<const> = geo.polar(part.x-player.x,part.y-player.y)+part.turn
	local x<const> = group.x+s16(cosine[h&255])*part.radius//65536
	local y<const> = group.y+s16(cosine[(h+192)&255])*part.radius//65536
	actor.chase(player,match,part,orbit_arrival,geo.polar(x-player.x,y-player.y),part.control,part.speed,true)
end

local orbit<const> = function(player,match,part,slide,dx,dy)
	part.radius=0xd80+(rng(match)&511)
	part.x,part.y=match.restart.x+dx,match.restart.y+dy
	part.speed=(slide and 20 or 26)+(rng(match)&7)
	part.control=slide and 0x308 or 2
	part.turn=player.side==(slide and 0 or 1) and -64 or 64
	orbit_step(player,match,part)
end

local pursue<const> = function(player,match,part,arrive,x,y,control,speed)
	local heading<const> = geo.polar(x-player.x,y-player.y)
	actor.chase(player,match,part,arrive,heading,control,speed,false)
end

-- 25426: each group of runs has one destination but a new pace per bend.
local function wander(player,match,part)
	if not match.restart.active then actor.return_home(player,match,part);return end
	if part.runs==0 then
		part.runs=(rng(match)&15)+9
		local roll<const> = rng(match)
		part.x,part.y=s16(roll)//128,player.y+(((roll&255)~128)-128)
	end
	part.runs=part.runs-1
	pursue(player,match,part,wander,part.x,part.y,0x50c,30+s16(jitter[rng(match)&15]))
end

local function drift(player,match,part)
	if not match.restart.active then actor.return_home(player,match,part);return end
	pursue(player,match,part,drift,part.x,part.y,0x306,30+s16(jitter[rng(match)&15]))
end

local function approach_slide(player,match,part)
	local group<const> = match.restart
	if part.closing and (not group.raised or math.abs(group.x-player.x)+math.abs(group.y-player.y)<0x300) then
		orbit(player,match,part,true,part.dx,part.dy)
		return
	end
	part.closing=group.raised
	pursue(player,match,part,approach_slide,group.x+part.dx*2,group.y+part.dy,0x306,25+s16(jitter[rng(match)&15]))
end

local function follow(player,match,part)
	local group<const> = match.restart
	if not group.active then actor.return_home(player,match,part)
	elseif group.pair_wait and group.pair_ready then
		local roll<const> = rng(match)
		orbit(player,match,part,false,(((roll&255)~128)-128)*2,(((roll>>7)&511)~256)-256)
	else pursue(player,match,part,follow,group.x+part.dx,group.y+part.dy,0x307,part.speed) end
end

local wait_pair<const> = function(player,match,part)
	if not match.restart.paired and not match.restart.active then actor.return_home(player,match,part) end
end

local meet_partner<const> = function(player,match,part)
	local group<const> = match.restart
	if not group.pair_wait then actor.return_home(player,match,part);return end
	group.pair_ready=true
	group.x,group.y=player.x,player.y
	player.graphic=player.x<0 and kit.pair_left+1 or kit.pair_right+1
	part.update=wait_pair
end

-- 251c6: roles are assigned before sampling any variation. Each runner
-- completes its first bend before observing the scorer's signals.
local teammate<const> = function(player,match,part)
	local group<const>,kind<const> = match.restart,match.score.kind
	if kind==routines.lineup then lead.lineup(player,match,part);return end
	if player==group.partner then
		actor.travel(player,match,part,meet_partner,clips.partner_x*part.sign,clips.partner_y,32)
		return
	end
	if kind==routines.quartet and player.role%3==0 then
		local i<const> = 2*(3-player.role//3)
		group.barrier=group.barrier-1
		actor.travel(player,match,part,lead.quartet_arrival,quartet[i]*part.sign,quartet[i+1],25)
		return
	end
	local roll<const> = rng(match)
	local dx<const> = ((roll&255)~128)-128
	if kind==routines.late_lead then
		part.x,part.y=player.x+(player.x<0 and roll&255 or -(roll&255)),player.y-(roll>>8)
		pursue(player,match,part,drift,part.x,part.y,0x306,30+s16(jitter[rng(match)&15]))
	elseif kind==routines.slide then
		part.dx,part.dy=dx,((roll>>8)~128)-128
		part.closing=false
		pursue(player,match,part,approach_slide,group.x+part.dx*2,group.y+part.dy,0x306,25+s16(jitter[rng(match)&15]))
	elseif kind==routines.solo then
		orbit(player,match,part,false,dx*2,(((roll>>7)&511)~256)-256)
	else
		part.dx,part.dy=dx,(((roll>>7)&511)~256)-256-0x180
		part.speed=31+s16(jitter[rng(match)&15])
		pursue(player,match,part,follow,group.x+part.dx,group.y+part.dy,0x307,part.speed)
	end
end

local begin<const> = function(player,match,part)
	player.scene_frac,player.scene_step,player.layer2,player.layer3,player.draw_z=0,0,0,0,0
	if player.side~=match.score.side then actor.defeated(player,match,part)
	elseif match.score.kind==routines.own_goal then
		part.runs=0
		wander(player,match,part)
	elseif match.owner==player then lead.begin(player,match,part)
	else teammate(player,match,part) end
end

local queue<const> = function(player,match)
	if not player.celebration then player.celebration={} end
	local part<const> = player.celebration
	part.sign=player.side==0 and 1 or -1
	part.update=begin
	match.restart.pending=match.restart.pending+1
end

return {queue=queue,begin=begin}

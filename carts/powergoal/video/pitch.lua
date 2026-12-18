local gpu<const> = require('cartlib/gx/gpu')
local list<const> = require('cartlib/gx/command_list')
local sprites<const> = require('video/sprites')
local fonts<const> = require('cartlib/text/font_catalog')
local signed16<const> = require('game/words').signed16
local vector<const> = require('game/geometry').vector
bss pitch_packets: word[1536]
local batch<const> = list.new(&pitch_packets[0],1536)
local font
local labels<const> = {}
local order<const>, xs<const>, ys<const>, actors<const> = {}, {}, {}, {}
local white<const>, turf<const>, mow<const> = 0xffc7e9c2, 0xff298858, 0xff2e9361
local cx, cy = 0, 0x1000

local init<const> = function()
	sprites.init()
	font = fonts.get('default')
	for _, text in ipairs({'P1', 'CPU', 'OPEN PLAY', 'P1 WINS', 'CPU WINS', 'DRAW', 'FULL TIME', 'START: REMATCH', 'KICK OFF', 'P1 GOAL!', 'CPU GOAL!', 'THROW IN', 'GOAL KICK', 'KEEPER',
		'AIM: ARROWS    X THROW    C PUNT', 'AIM: ARROWS   HOLD X / C TO KICK', 'CORNER KICK', 'P1 CORNER', 'CPU CORNER', 'ATTACK >', 'X SHOOT / TACKLE    C PASS', 'X / C TO RESTART'}) do
		local row<const> = {}
		fonts.write_glyph_range(font, text, 1, #text, row)
		labels[text] = row
	end
end

local text<const> = function(key, x, y)
	local row<const> = labels[key]
	for i = 1, row.glyph_count do list.blit(row[i], batch, x+row.x_offsets[i], y) end
end
local score<const> = function(n, x)
	n = math.min(n,99)
	list.blit(font.items[48+n//10], batch, x, 6)
	list.blit(font.items[48+n%10], batch, x+8, 6)
end

-- Broadcast follow view for the open match. World X and Y grow opposite to
-- screen axes on the flipped F3. Pitch planes and player inputs share one
-- orientation. Camera coordinates are presentation only, never actor input.
local px<const> = function(x) return 160+((cx-x) >>> 4) end
local py<const> = function(y) return 111+(cy-y) // 20 end

local line<const> = function(x0, y0, x1, y1)
	batch:line(px(x0), py(y0), px(x1), py(y1), white)
end

local area<const> = function(x, side, depth, y0, y1)
	local edge<const> = x-side*depth
	line(x,y0,edge,y0); line(edge,y0,edge,y1); line(edge,y1,x,y1)
end

local grass<const> = function()
	batch:rect(0,0,320,224,0xff194e45)
	local top<const>, bottom<const> = py(0x1d80), py(0x280)
	local left<const>, right<const> = px(0x1c00), px(-0x1c00)
	batch:rect(left,top,right+1,bottom+1,turf)
	for strip = 0, 13, 2 do
		local x<const> = 0x1c00-strip*0x400
		batch:rect(px(x),top,px(x-0x400),bottom,mow)
	end
	line(0x1c00,0x1d80,-0x1c00,0x1d80); line(0x1c00,0x280,-0x1c00,0x280)
	line(0,0x280,0,0x1d80)
	if math.abs(cx) < 0x1000 then
		local x, y = 0x500, 0
		for i = 1, 24 do
			local nx<const>, ny<const> = vector((i*256)//24,0x500)
			line(x,y+0x1000,signed16(nx),signed16(ny)+0x1000)
			x, y = signed16(nx), signed16(ny)
		end
		batch:rect(px(0)-1,py(0x1000)-1,px(0)+2,py(0x1000)+2,white)
	end
	for sign = -1, 1, 2 do
		local x<const> = sign*0x1c00
		line(x,0x280,x,0x1d80)
		area(x,sign,0x800,0x700,0x1900); area(x,sign,0x400,0xb80,0x1480)
		if math.abs(x-cx) < 0xc00 then
			local mouth<const>, rear<const> = px(x), px(x+sign*0x120)
			local topnet<const>, bottomnet<const> = py(0x1300), py(0xd00)
			batch:rect(math.min(mouth,rear),topnet-6,math.max(mouth,rear)+1,bottomnet+1,0xff6a9691)
			for yy = topnet-4, bottomnet, 4 do batch:line(mouth,yy,rear,yy-2,0xffadcdba) end
			batch:line(mouth,topnet-6,mouth,bottomnet-6,0xfffaf5dc)
			batch:line(mouth,bottomnet-6,mouth,bottomnet+1,0xfffaf5dc)
		end
	end
end

local present<const> = function(m, target)
	local b<const> = m.ball
	if m.phase=='corner' then
		local focus<const> = m.corner_focus or b
		cx=math.max(-0x1820,math.min(0x1820,signed16(focus.x)))
		cy=math.max(0x690,math.min(0x1a30,focus.y))
	else
		cx = math.max(-0x1400, math.min(0x1400,signed16(b.x)))
		cy = math.max(0x920, math.min(0x16e0,b.y))
	end
	local viewport<const> = target+(8 << 16)
	gpu.draw_target(viewport, 320 | (224 << 16))
	list.begin(batch,0,viewport)
	grass()
	local g<const> = m.aim
	if g.draw then
		local s16lit<const> = signed16(g.draw_lit)
		local x,y=g.draw_x,g.draw_y
		for i=1,12 do
			x,y=(x+g.dx) & 0xffff,(y+g.dy) & 0xffff
			local id<const> = (i==1 and g.first_id or g.other_id)+(i>s16lit and 1 or 0)
			sprites.draw(batch,id,0,px(signed16(x)),py(signed16(y)))
		end
	end
	local n = 0
	for side = 0, 1 do
		local t<const> = m.teams[side]
		for i = 0, 10 do
			local a<const> = t[i]
			local x<const>, y<const> = px(signed16(a.x)), py(a.y)
			if x >= -32 and x < 352 and y >= 0 and y < 264 then
				n = n+1; actors[n], xs[n], ys[n] = a, x, y
				local j = n
				while j > 1 and ys[order[j-1]] > y do order[j] = order[j-1]; j = j-1 end
				order[j] = n
				batch:rect(x-5,y-1,x+5,y+1,0xff206d46)
			end
		end
	end
	local bx<const>, by<const> = px(signed16(b.x)), py(b.y)
	batch:rect(bx-3,by-1,bx+4,by+1,0xff164733)
	for i = 1, n do
		local j<const> = order[i]
		local a<const>, x<const>, y<const> = actors[j], xs[j], ys[j]
		if a.slot==10 then
			for i=1,a.draw_count do
				sprites.draw(batch,a.ids[i],a.draw_kits[i],px(signed16(a.xs[i])),py(a.ys[i])-(signed16(a.zs[i]) >>> 4))
			end
		else sprites.draw(batch,a.graphic,a.kit,x,y-(signed16(a.height) >>> 4)) end
		if a == m.selected then
			local head<const> = y-(signed16(a.height) >>> 4)
			batch:triangle(x-4,head-32,x+4,head-32,x,head-27,0xffffda46)
		end
	end
	if not m.ball_stopped then sprites.draw(batch,0x295,0,bx,by-(b.z >>> 4)) end
	-- Radar communicates where the goal/teammates are beyond the camera.
	batch:rect(225,178,318,222,0xff123c39)
	batch:rect(227,180,316,220,0xff247754)
	batch:line(271,180,271,219,0xff69ae82)
	for side = 0, 1 do
		local t<const> = m.teams[side]
		for i = 0, 10 do
			local a<const> = t[i]
			local x<const>, y<const> = 271-signed16(a.x) // 164, 200-(a.y-4096) // 184
			batch:rect(x-1,y-1,x+2,y+2,side == 0 and 0xff68b0ff or 0xfffff1d8)
			if a == m.selected then batch:rect(x-2,y-2,x+2,y-1,0xffffd747) end
		end
	end
	local ballx<const>, bally<const> = 271-signed16(b.x) // 164,200-(b.y-4096) // 184
	batch:rect(ballx-1,bally-1,ballx+2,bally+2,0xffffd747)
	batch:rect(0,0,320,20,0xff102931)
	batch:rect(4,4,8,15,0xff6cb8df); text('P1',13,6); score(m.score[0],34)
	batch:rect(56,9,62,11,white); score(m.score[1],69); text('CPU',90,6)
	local label = 'OPEN PLAY'
	if m.phase == 'kickoff' then label = 'KICK OFF' elseif m.phase == 'goal' then label = m.goal_side == 0 and 'P1 GOAL!' or 'CPU GOAL!'
	elseif m.phase == 'corner' then label = m.restart_side==0 and 'P1 CORNER' or 'CPU CORNER' elseif m.phase == 'throw' then label = 'THROW IN'
	elseif m.phase == 'keeper' then label = 'KEEPER' elseif m.phase == 'goal kick' then label = 'GOAL KICK' end
	if m.phase == 'full time' then label = 'FULL TIME' end
	text(label,138,6)
	list.blit(font.items[48+m.seconds//60],batch,221,6)
	list.blit(font.items[58],batch,227,6)
	list.blit(font.items[48+(m.seconds%60)//10],batch,231,6)
	list.blit(font.items[48+m.seconds%10],batch,237,6)
	text('ATTACK >',264,6)
	batch:rect(0,210,217,224,0xff163d39)
	if m.corner_announcement~=0 then
		local age<const> = m.tick-m.banner_start
		local shift<const> = age<42 and (42-age)*4 or math.max(0,age-102)*-4
		local left<const> = 126+(m.corner_announcement>0 and shift or -shift)
		batch:rect(left-4,25,left+74,41,0xff163d39)
		text('CORNER KICK',left,30)
	end
	if m.phase == 'full time' then
		batch:rect(98,88,222,127,0xff102931)
		if m.score[0] > m.score[1] then text('P1 WINS',137,99)
		elseif m.score[0] < m.score[1] then text('CPU WINS',137,99)
		else text('DRAW',147,99) end
		text('START: REMATCH',122,113)
	elseif m.phase=='corner' and m.restart_side==0 then text('AIM: ARROWS   HOLD X / C TO KICK',6,214)
	elseif m.phase == 'keeper' and m.taker.side == 0 then text('AIM: ARROWS    X THROW    C PUNT',6,214)
	elseif m.restart_side == 0 and m.phase ~= 'play' and m.phase ~= 'kickoff' and m.phase ~= 'goal' then text('X / C TO RESTART',6,214)
	else text('X SHOOT / TACKLE    C PASS',6,214) end
	list.submit_fenced(batch)
end
return {init=init, present=present}

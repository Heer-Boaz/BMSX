local list<const> = require('cartlib/gx/command_list')
local art<const> = require('video/indexed')
local stadium<const> = require('video/stadium')
local goal_mesh<const> = require('video/stadium_planes').goal_mesh
local project<const> = require('video/camera').project
local atlas<const> = require('cartlib/gx/atlas')
local vram<const> = require('cartlib/gx/vram')
local gp0<const> = require('cartlib/gx/gp0')
local upload<const> = require('cartlib/gx/upload').packed16
local material<const> = require('bmsx/assets').bin_ic_confetti_addr
local strips<const>: *u8 = material+11*3584+32
local phase_mode<const>,phase_uv<const> = {},{}
local order<const>,xs<const>,ys<const>,scales<const> = {},{},{},{}
-- These CLUTs live in the film workspace, never in the persistent
-- palette directory used by the next cabinet session.
local traded_kits<const> = {}
local area,bound,confetti_bank

local bind<const> = function(batch,match,f)
	if not area then area=atlas.allocate(88,236,64,256) end
	local x<const>,y<const> = area.x,area.y
	for i=0,10 do
		upload(material+3584*i,x+8*i,y,8,224)
		phase_mode[i]=gp0.palette4_draw_mode(x,i*32,y,0)
		phase_uv[i]=gp0.uv(i*32,y)
	end
	upload(material+11*3584,x,y+235,16,1)
	confetti_bank=gp0.uv_clut(0,0,x,y+235)
	if f.ending==3 then
		-- 26022 copies each member's active 32 pens; 26c02 changes
		-- only pens 1..5. Build both outcomes once. The actor task
		-- selects the alternate after the actual handover.
		if batch.word_count+176>batch.word_capacity then list.submit(batch) end
		local p: *word = batch.words+batch.word_count*4
		for i=1,22 do
			local a<const> = match.players[i]
			local other<const> = match.players[(1-a.side)*11+a.slot+1]
			local base<const> = a.is_goalkeeper and 14 or 8
			local own<const>,away<const> = art.banks[base+2*a.kit],art.banks[base+2*other.kit]
			local tx<const>,ty<const> = x+(a.side<<5),y+224+a.slot
			local dest<const> = gp0.pair16(tx,ty)
			p[0]=gp0.vram_to_vram;p[1]=gp0.pair16((own>>12)&1008,own>>22);p[2]=dest;p[3]=0x10020
			p[4]=gp0.vram_to_vram;p[5]=gp0.pair16(((away>>12)&1008)+1,away>>22)
			p[6]=dest+1;p[7]=0x10005;p=p+32
			traded_kits[i]=gp0.uv_clut(0,0,tx,ty)
		end
		batch.word_count=batch.word_count+176
	end
	bound=f
end

local release<const> = function()
	if area then vram.release(area);area=nil;bound=nil end
end

local draw<const> = function(batch,match,f,level)
	if bound~=f then bind(batch,match,f) end
	stadium.boards(match,batch,art.draw)
	local posts<const>,variant<const> = stadium.posts,stadium.project_goals(match)
	local count=0
	for i=1,23 do
		local a<const> = i==23 and f.marshal or match.players[i]
		if a.film_model~=0 then
			local sc<const>,sx<const>,sy<const> = project(match,a.x,a.y,0)
			if sc>0 and ((sx+208)&65535)<416 and ((sy+88)&65535)<360 then
				xs[i],ys[i],scales[i]=160-sx,240-sy,sc
				local j=count+1
				while j>1 do
					local prev<const> = order[j-1]
					local b<const> = prev==23 and f.marshal or match.players[prev]
					if b.y>=a.y then break end
					order[j]=prev;j=j-1
				end
				order[j]=i;count=count+1
			end
		end
	end
	-- Merge the two goal sprites into the cast in descending world depth.
	-- At equal depth the actors precede the post, as on the playing field.
	local post=2
	for j=1,count do
		local i<const> = order[j]
		local a<const> = i==23 and f.marshal or match.players[i]
		while post>0 and posts[post].depth>a.y do
			if posts[post].visible then stadium.draw_post(batch,variant,posts[post],art.draw) end
			post=post-1
		end
		local sc,lod,kit<const> = scales[i],0,a.kit*2
		local goal<const>,model<const> = a.is_goalkeeper,a.film_model
		if not goal and model<3 and sc<=0x20000 then lod=0x6e6;sc=sc*2 end
		local unit<const> = 256-math.max(0,(0x40000-sc)//1024)
		local x<const>,y<const> = xs[i],ys[i]
		local id=a.graphic+lod
		if goal and model==2 then id=id+0xf0d-0xb9 end
		local shirt,body
		if model==3 and f.ending==3 and f.traded[a.slot] then
			shirt=traded_kits[i]
			if id>=0x16e9+(a.side==0 and 14 or 0)+(goal and 28 or 0)+11 then body=shirt end
		end
		art.draw(batch,id,kit,x,y,unit,unit,false,body)
		if model==3 and i~=23 then
			if a.film_prop~=0 then art.draw(batch,a.film_prop,0,x,y,unit,unit) end
			if a.film_shirt~=0 then art.draw(batch,a.film_shirt,kit,x,y,unit,unit,false,shirt) end
		end
	end
	for i=post,1,-1 do
		if posts[i].visible then stadium.draw_post(batch,variant,posts[i],art.draw) end
	end
	goal_mesh(batch,variant,posts)
	-- 273a6: indexed confetti in front of the brigades and behind PF0.
	-- The compiler deduplicates all 27 scroll-latch phases into 11 strips.
	local offset<const> = ((f.age-19)%27)*10
	if batch.word_count+50>batch.word_capacity then list.submit(batch) end
	local ink<const> = level==128 and gp0.draw_raw_textured_rectangle or gp0.draw_textured_rectangle|(level*0x010101)
	for i=0,9 do
		local id<const> = strips[offset+i]
		batch:mode(phase_mode[id])
		local p<const>: *word = batch.words+batch.word_count*4
		p[0]=ink;p[1]=i<<5;p[2]=confetti_bank|phase_uv[id];p[3]=0xe00020
		batch.word_count=batch.word_count+4
	end
end
return {draw=draw,release=release}

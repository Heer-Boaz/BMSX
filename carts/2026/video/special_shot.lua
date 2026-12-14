local rom<const> = require('bmsx/assets')
local images<const> = require('video/illustrations')
local art<const> = require('video/indexed')
-- 10bfc/10858/10ca6 use HALF the ordinary actor zoom and no field
-- LOD. The black field and the white-lit actor are separate F3 layers.
local draw<const> = function(batch,g)
	local a<const> = g.actor
	if g.graphic~=0 and g.scale>0 then
		local sc=g.scale>>1
		if g.aura then sc=(g.scale*g.aura)//40+1 elseif g.field_pose then sc=g.scale end
		local u<const> = math.min(256,(sc+1023)//1024)
		local x<const>,y<const> = 160-g.col,240-g.row
		local mirror<const> = a.side~=0
		if g.variant~=2 then
			-- 10a72 copies the selected 32-pen kit to 8c0. The sprite
			-- contains only those pens: sample the active source CLUT.
			art.draw(batch,g.graphic,8+2*a.kit-0x8c,x,y,u,u,mirror)
		elseif g.aura then art.draw(batch,g.graphic,0,x,y,u,u)
		elseif g.field_pose then art.draw(batch,g.graphic,a.kit*2,x,y,u,u)
		else
			art.draw(batch,g.graphic+12,0,x,y,u,u,mirror)
			art.draw(batch,g.graphic,0,x,y,u,u,mirror)
		end
	end
	if g.boot and g.bs>0 then
		local u<const> = math.min(256,((g.bs>>1)+1023)//1024)
		art.draw(batch,0x51,2*0x45,160-g.bcol,240-g.brow,u,u)
	end
	if g.caption~=0 then
		local n<const> = g.caption
		-- 23986 submits these bands with line scroll. Their settled
		-- PF origin in the active display is 1 pixel past the tile grid.
		local out<const> = math.max(0,n-98)*16
		images.panel(batch,g.variant==2 and rom.image_announce_hyper_addr or rom.image_announce_super_addr,33+math.max(0,18-n)*16-out,64,160,48,0)
		images.panel(batch,rom.image_announce_shoot_addr,129-math.max(0,18-math.max(0,n-28))*16+out,112,160,48,0)
	end
end
return {draw=draw}

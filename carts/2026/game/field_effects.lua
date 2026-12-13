local rng<const> = require('game/random').longword
local sound<const> = require('game/sound')
-- 775a/778e: eleven reusable work records, first free wins. A free
-- record loses its program, NOT its remaining words. In particular 80aa
-- does not write +0a; an ordinary ground bounce at 838e writes heading.
local emit<const> = function(ball,kind,x,y,z)
	local e=ball.effects
	if not e then e={used=0,visible=0,order={}};ball.effects=e end
	for i=1,11 do
		local p=e[i]
		if not p then p={aux=0,frame=0};e[i]=p end
		if not p.kind then
			p.kind=kind;p.x=x;p.y=y;p.z=z;p.new=true
			e.used=math.max(e.used,i);return p
		end
	end
end

-- 8658/10d08/10d10/10dd8. The dirt stays at the published pitch
-- location while the actual ball travels on. Boots/equipment bounce;
-- the last kind rises and blinks. Each has its own clip and lifetime.
local advance<const> = function(match)
	local e<const> = match.ball.effects
	if not e then return end
	local visible,last=0,0
	for i=1,e.used do
		local p<const> = e[i]
		local k<const> = p.kind
		if not k then goto next_fx end
		if p.new then
			p.new=false
			if k==0 then
				p.aux=0x136f+(((p.aux+16)>>3)&28);p.y=p.y+1;p.left=16
			elseif k==4 then
				p.z=0x100+(rng(match)&127);p.vx=(32+(rng(match)&15))*(p.x<0 and 1 or -1);p.left=-1
			else
				p.aux=k==2 and 0x16af or 0x16b5;p.z=0
				p.vx=(32+(rng(match)&15))*(p.x<0 and 1 or -1)
				p.vz=24+(rng(match)&31);p.frame=0;p.left=70;sound.play(0x23)
			end
		end
		if k==0 then
			p.graphic=p.aux+((16-p.left)>>2);p.left=p.left-1
			if p.left==0 then p.kind=nil end
		elseif k==4 then
			p.z=p.z+4
			if p.left<0 then
				local n<const> = p.vx
				if n==0 or n==-1 then p.left=30
				else p.vx=n+(n<0 and 1 or -1);p.x=p.x+p.vx end
			end
			if p.left>=0 then
				p.left=p.left-1
				if p.left==0 then p.kind=nil;goto next_fx end
				if p.left&1~=0 then last=i;goto next_fx end
			end
			p.frame=(p.frame+1)&65535;p.graphic=0x16bb+((p.frame>>3)&3)
		else
			p.left=p.left-1
			if p.left==0 then p.kind=nil;goto next_fx end
			p.x=p.x+p.vx;p.vz=p.vz-3;p.z=p.z+p.vz
			if p.z<0 then
				p.vz=(-p.vz)>>1;p.z=p.z+p.vz
				if p.z<0 then p.z=0;p.vx=p.vx//2 end
			end
			if p.z>=8 then p.frame=p.frame+0x55;if p.frame>=0x600 then p.frame=0 end end
			local cell<const> = p.frame>>8
			p.graphic=p.aux+(p.x<0 and cell or 5-cell)
		end
		-- Later ball tasks may reuse this record after its final sprite
		-- was submitted. Only the published coordinates feed presentation.
		p.draw_x,p.draw_y,p.draw_z=p.x,p.y,k==0 and 0 or p.z
		visible=visible+1;e.order[visible]=i
		if p.kind then last=i end
		::next_fx::
	end
	e.visible=visible;e.used=last
end
return {emit=emit,advance=advance}

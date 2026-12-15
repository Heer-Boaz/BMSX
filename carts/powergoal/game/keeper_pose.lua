local data<const> = require('game/rom_data')
local geom<const> = require('game/geometry')
local s16<const> = require('game/words').signed16
local rom<const>: *u16 = data.keeper_sequences

-- 228e2 / 22996 submit BEFORE advancing. Four world-space body/hand
-- submissions can occur when a get-up enters a carry in the same slot.
local submit<const> = function(k,id,kit)
	local i<const> = k.draw_count+1
	k.ids[i],k.draw_kits[i],k.xs[i],k.ys[i],k.zs[i]=id,kit,k.x,k.y,k.height
	k.draw_count=i
end
local reset<const> = function(k)
	k.frame,k.countdown=0xffff,0
end
local body<const> = function(k,seq,directional)
	k.sequence=seq
	local ix=k.frame
	if ix>=0x8000 then ix=0 end
	local base<const> = (seq-0x21894) >> 1
	local id=rom[base+ix*2+1]
	local kit=k.kit
	if directional then
		id=id+k.dir
		if s16(k.height)>=10 then kit=k.side+0x31 end
	end
	k.graphic=id
	submit(k,id,kit)
	local before<const> = k.countdown
	k.countdown=(before-1) & 0xffff
	if before~=0 then return k.countdown>=0x8000 end
	ix=(k.frame+1) & 0xffff
	local graphic<const> = rom[base+s16(ix)*2+1]
	if graphic==0 then k.frame,k.countdown=0xffff,0; return true
	elseif graphic==0xffff then k.frame,k.countdown=0,rom[base]
	else k.frame,k.countdown=ix,rom[base+s16(ix)*2] end
	return k.countdown>=0x8000
end
local hand<const> = function(k,directional)
	local ix=k.frame
	if ix>=0x8000 then ix=0 end
	local id<const> = rom[((k.overlay-0x21894) >> 1)+ix]+(directional and k.dir or 0)
	submit(k,id,0)
end

-- Original selector literals for the fixed near view. Unlike 228e2 these
-- sequences already contain oriented graphic IDs. The EC=0/4 ambiguity
-- depends on the shot direction, not on the keeper's side alone.
local select<const> = function(k,entry,launch)
	local side<const>, dir<const> = k.side,k.dir & 7
	if entry==0x20ab8 then
		k.sequence,k.overlay=side==1 and 0x2235c or 0x22394,side==1 and 0x225d0 or 0x225ea
	elseif entry==0x20b6a then
		k.sequence,k.overlay=side==1 and 0x223cc or 0x223ec,side==1 and 0x22604 or 0x22612
	elseif entry==0x20c1c then
		k.sequence,k.overlay=side==1 and 0x2240c or 0x22414,side==1 and 0x22620 or 0x22622
	elseif entry==0x20cce then k.sequence=side==1 and 0x2241c or 0x2242c
	elseif entry==0x20312 or entry==0x20800 then
		local d=dir
		if entry==0x20800 then k.dir=geom.octant(k.facing); d=k.dir & 7 end
		if d==0 then d=(launch & 128)==0 and 7 or 1
		elseif d==4 then d=(launch & 128)==0 and 5 or 3 end
		local group=d-1
		if d>=5 then group=d-2 end
		if entry==0x20312 then
			k.dir=d
			k.overlay=0x22720+side*0x30+group*8
			k.sequence=0x21fcc+side*0x78+group*0x14
		elseif group==1 or group==4 then k.sequence=group==1 and 0x221ac or 0x221c0
		else k.sequence=0x21fcc+side*0x78+group*0x14 end
	elseif entry==0x20d2c or entry==0x20ec8 then
		local second=(k.facing & 128)~=0
		if (k.facing & 255)==(side==1 and 0 or 128) then second=(launch & 128)==0 end
		if entry==0x20d2c then
			k.sequence=0x22224+side*0x30+(second and 0x18 or 0)
			k.overlay=0x226f8+side*0x14+(second and 10 or 0)
		else k.sequence=0x22284+side*0x20+(second and 16 or 0) end
	else
		local group=dir
		if dir==2 or dir==6 then group=side==1 and 0 or 3
		elseif dir>=3 then group=dir-(dir==7 and 2 or 1) end
		if entry==0x1fd42 then k.sequence,k.overlay=0x21b04+group*0x1c,0x22624+group*12
		elseif entry==0x2002a then k.sequence,k.overlay=0x21c54+group*0x30,0x2266c+group*22
		else k.sequence,k.overlay=0x22528+group*0x1c,0x22794+group*12 end
	end
end

return {body=body,hand=hand,reset=reset,select=select}

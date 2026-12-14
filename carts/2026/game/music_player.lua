local mixer<const> = require('audio/mixer')

-- Independent band and announcer transports. Both consume absolute
-- sample positions from ROM and keep the fractional bar remainder.
local new<const> = function(priority)
	local owner<const> = {mask=0}
	local score: *word
	local base,carry,pos,last,fade_at,fade_pos,fade_end,master
	local playing,fading=false,false
	local stop<const> = function()
		playing,fading=false,false
		mixer.stop(owner)
	end
	local start<const> = function(addr,at)
		stop()
		score=addr
		base,carry,pos,last=at,0,5,5+4*score[3]
		master=4096
		playing=true
	end
	local fade<const> = function(now)
		fade_at,fade_pos,fade_end=now,last,last+score[4]*2
		fading=true
	end
	local update<const> = function(now,limit)
		if fading then
			local level=master
			while fade_pos<fade_end and now-fade_at>=score[fade_pos] do
				level=score[fade_pos+1]
				fade_pos=fade_pos+2
			end
			if level~=master then
				master=level
				mixer.gain(owner,master,now)
			end
			if fade_pos==fade_end then fading=false end
		end
		while playing do
			local at<const> = base+score[pos]
			if at-limit>0 then return end
			mixer.note(owner,priority,at,score[pos+1],score[pos+2],master,score[pos+3],limit)
			pos=pos+4
			if pos==last then
				if score[0]==0 then playing=false;return end
				pos=5
				base=base+score[0]
				carry=carry+score[1]
				if carry>=score[2] then carry=carry-score[2];base=base+1 end
			end
		end
	end
	owner.start,owner.fade,owner.stop,owner.update=start,fade,stop,update
	return owner
end
return {new=new}

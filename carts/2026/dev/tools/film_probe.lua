-- Offline: World CPU work RAM and F3 line mixer at the same vblank.
local read,actors,fade
local scroll={}
_G.ic94_film_scroll=manager.machine.devices[':maincpu'].spaces.program:install_write_tap(0x660000,0x66000f,'film_scroll',function(off,value,mask)
 scroll[off]=((scroll[off] or 0)&~mask)|(value&mask)
end)
return function(out,age,ram,sc)
 if age<0 then read:close();actors:close();return end
 if age==0 then
  read=assert(io.open(out..'/film.csv','w'));actors=assert(io.open(out..'/actors.bin','wb'))
  read:write('age,tick,film,subject,target_x,target_y,follow,look,margin,angle,height,focal,scroll_x,scroll_y,fade,waiting,posing,parade,camera,go,mixer,line_offset,sprite,pf1,pf2,pf3,pf4,rng,pf1x,pf1y\n')
 end
 local w=function(a)return ram:read_u16(a) end
 local b=function(a)return ram:read_u8(a) end
 local bank=w(0x40810c)
 local function plane(a)return w(a+bank) end
 read:write(table.concat({age,w(0x408114),w(0x412864),ram:read_u32(0x411d42),w(0x410b70),w(0x410b72),b(0x411d48),w(0x411d40),w(0x411d46),w(0x411916),w(0x411918),w(0x41191a),w(0x408144),w(0x40813c),
 b(0x41286a),b(0x41286b),b(0x41286c),b(0x41286d),b(0x41286e),b(0x41286f),plane(0x626200),w(0x40810c),plane(0x627400),plane(0x62b000),plane(0x62b200),plane(0x62b400),plane(0x62b600),w(0x40e85c),scroll[0x660000]&65535,scroll[0x660008]&65535},',')..'\n')
 for i=0,21 do
  local a=0x40f568+i*256
  actors:write(string.pack('<I2I2I2I2I2I2I2I2',w(a+8),w(a+10),w(a+12),w(a+6),w(a+0x1c),w(a+0x1e),w(a+4),w(a+0xe)))
 end
 if not fade and b(0x41286a)~=0 then fade=age end
 local mid=fade and (age==fade+32 or age==fade+35)
 if age==340 or age==3300 or mid then
  local h=assert(io.open(('%s/film-%04d.ctrl'):format(out,age),'wb'))
  for i=0x660000,0x66000c,4 do h:write(string.pack('>I4',scroll[i])) end
  h:close()
  for _,span in ipairs({{'pf',0x610000,0x8000},{'line',0x620000,0x10000},{'pal',0x440000,0x8000}}) do
   local fp=assert(io.open(('%s/film-%04d.%s'):format(out,age,span[1]),'wb'))
   fp:write(ram:read_range(span[2],span[2]+span[3]-1,8))
   fp:close()
  end
 end
 if mid or (age>=331 and age<=358) or age==75 or age==220 or age==340 or age%300==0 or age==5101 or age==5170 or age==5210 or age==5660 then
  assert(not sc:snapshot(('%s/film-%04d.png'):format(out,age)))
 end
end

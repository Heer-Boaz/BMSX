-- Isolate World note and sequence commands before the title camera starts. Run the
-- identical cold boot with IC94_CONTROL=1 to distinguish unrelated voices.
local m=manager.machine
local f3=m.devices[':maincpu'].spaces.program
local en=m.devices[':taito_en:audiocpu'].spaces.program
local screen=m.screens[':screen']
local out=os.getenv('IC94_OUT')
local file=assert(io.open(out..'/effects.csv','w'));file:write('frame,cue,slot,bank,pitch,start9,end9,acc9,control,left,right,k1,k2,active,time\n')
local masks={[0]=0xfff,[1]=0xfffe,[2]=0x1fff,[3]=0xffe0,[4]=0x1fff,[5]=0xffe0,[6]=0xfff0,[7]=0xfff0,[8]=0xff00,[9]=0xff00,[10]=0x1fff,[11]=0xffff}
-- Optional ONE isolated descriptor, released by its real 1ac4 packet.
-- Retain oscillator register changes only, relative to its own attack.
local gate=tonumber(os.getenv('IC94_NOTE_GATE'))
local levels,voice,origin
if gate then levels=assert(io.open(out..'/levels.bin','wb')) end
local regs,banks,acc,handles={},{},{},{}
for v=0,31 do regs[v]={};banks[v]=0;acc[v]=0 end
local page=en:read_u16(0x20001e)&127;local active=31;local cue=-1
handles[#handles+1]=en:install_write_tap(0x300000,0x30003f,'cue_bank',function(off,value,mask)
 local v=(off-0x300000)//2;banks[v]=banks[v]&~mask|value&mask end)
handles[#handles+1]=en:install_write_tap(0x200000,0x20001f,'cue_es',function(off,val,mask)
 local i=(off-0x200000)//2
 if i==15 then if mask&255~=0 then page=val&127 end;return end
 if i==13 and mask&255~=0 then active=val&31 end
 if page>=32 or not masks[i] then return end
 local r=regs[page];local bits=mask&masks[i];local old=r[i];r[i]=(old or 0)&~bits|val&bits
 if i==10 or i==11 then acc[page]=acc[page]|(bits<<(i==10 and 16 or 0)) end
 if i==0 and r[0]&3==0 and acc[page]==0x1fffffff then
  if levels and cue~=-1 and not origin then
   voice=page;origin=m.time:as_double();levels:write(string.pack('<I4B',0,r[8]>>8))
  end
  file:write(table.concat({screen:frame_number(),cue,page,banks[page],r[1],(r[2]<<16)|r[3],(r[4]<<16)|r[5],(r[10]<<16)|r[11],r[0],r[8],r[9],r[7],r[6],active,m.time:as_double()},','),'\n');acc[page]=0
 elseif page==voice and old~=r[i] then
  local at=(m.time:as_double()-origin)*29761//1
  if i==8 then levels:write(string.pack('<I4B',at,r[i]>>8))
  elseif i==0 and r[0]&3~=0 then levels:write(string.pack('<I4B',at,0));voice=nil end
 end
end)
-- Space-separated command groups; '+' sends the same simultaneous
-- commands as 3ba6/3bb0, without an artificial 35-frame gap.
-- The paid route uses ONLY cabinet switches. Decode actual producer
-- publications, not expected calls from the BMSX controller.
local paid=os.getenv('IC94_PAID')
local field=os.getenv('IC94_FIELD_SWITCHES')
local ring,previous
local fields,changes
if paid or field then
 ring=assert(io.open(out..'/packets.csv','w'));ring:write('frame,time,packet,tick\n')
 handles[#handles+1]=f3:install_write_tap(0xc00480,0xc00483,'cabinet_ring',function(_,v,k)
  if previous and k&0xffff0000~=0 then
   local next=((v>>16)&65535)//2
   while previous~=next do
    local len=f3:read_u8(0xc00000+previous)
    local bytes={}
    for i=1,len-1 do bytes[i]=('%02x'):format(f3:read_u8(0xc00000+((previous+i)&1023))) end
    ring:write(screen:frame_number(),',',('%.9f'):format(m.time:as_double()),',',table.concat(bytes),',',f3:read_u16(0x408114),'\n')
    previous=(previous+len)&1023
   end
  end
 end)
end
if paid then
 local ioport=m.ioport.ports
 fields={coin=ioport[':EEPROMIN']:field(16),start=ioport[':IN.0']:field(0x1000),a=ioport[':IN.0']:field(1)}
 changes={[1050]={'coin',1},[1055]={'coin',0},[2800]={'start',1},[2805]={'start',0},
          [3200]={'a',1},[3205]={'a',0},[3600]={'a',1},[3605]={'a',0},[3910]={'a',1},[3915]={'a',0}}
end
-- For long isolated EN programs keep the cabinet out of attract mode.
-- The original EN processor, its score memory and ES board keep running.
local isolated=os.getenv('IC94_ISOLATE_BOARD')
local finish=tonumber(os.getenv('IC94_END_FRAME') or '945')
local groups={}
if not paid and not field then for group in os.getenv('IC94_COMMANDS'):gmatch('%S+') do groups[#groups+1]=group end end
local function issue(id,release)
   cue=id
   local p=f3:read_u32(0x7f948+4*cue)
   local kind=f3:read_u8(p)
   local a,b=f3:read_u8(p+1),f3:read_u8(p+2)
   local packets
   if kind==2 then -- 19e4
    local c,d,e,g=f3:read_u8(p+3),f3:read_u8(p+4),f3:read_u8(p+5),f3:read_u8(p+6)
    packets=release and {5,0x8f,a,c,g} or {6,0x8d,a,c,d,e,6,0x8e,a,c,g,b}
   elseif kind==3 then -- 19ae: the descriptor contains the ring packet
    packets={}
    for i=1,a do packets[i]=f3:read_u8(p+i+1) end
   else -- 18f0..191e: one sequence start and its volume
    assert(kind==0 and a<128)
    packets={3,0x81,a,4,0x86,a,b}
   end
   local producer=f3:read_u16(0xc00480)//2
   for _,v in ipairs(packets) do f3:write_u8(0xc00000+producer,v);producer=(producer+1)&1023 end
   f3:write_u16(0xc00480,2*producer)
end
handles[#handles+1]=emu.add_machine_frame_notifier(function()
 local f=screen:frame_number()
 if isolated and f>=600 then
  if f==600 then
   local cpu=m.devices[':maincpu']
   cpu.state['SR'].value=0x2700;f3:write_u16(0x400000,0x60fe);cpu.state['PC'].value=0x400000
  end
  f3:write_u32(0x4a0000,0)
 end
 if field or paid then
  if f==1000 then previous=f3:read_u16(0xc00480)//2 end
  if field then return end
  if changes[f] then fields[changes[f][1]]:set_value(changes[f][2]) end
  if f==4450 then ring:close();file:close();m:exit() end
  return
 end
 if f>=650 and (f-650)%35==0 and not os.getenv('IC94_CONTROL') then
  local group=groups[(f-650)//35+1]
  if group then for id in group:gmatch('%x+') do issue(tonumber(id,16)) end end
 end
 if gate and f==650+gate then issue(cue,true) end
 if f==finish then if levels then levels:close() end;file:close();m:exit() end
end)
_G.intcup94_effect_observation=handles
if field then dofile(field) end

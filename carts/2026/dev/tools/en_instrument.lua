-- Offline patch compiler. No DAC capture, no match inputs. The game CPU
-- idles with interrupts masked; the EN board receives one programmed key
-- at a time. Only that key's oscillator controls leave this process.
local m=manager.machine
local cpu=m.devices[':maincpu']
local main=cpu.spaces.program
local en=m.devices[':taito_en:audiocpu'].spaces.program
local screen=m.screens[':screen']
local keys=assert(io.open('keys.bin','rb'))
local seq,vol,count=string.unpack('>BBI2',keys:read(4))
local fade_length,probe=string.unpack('>BB',keys:read(2))
local issued
local from,to,dwell,fine,fade
if fade_length~=0 then
 from,to,dwell,fine=string.unpack('>BBBB',keys:read(fade_length))
 fade=assert(io.open('fader.bin','wb'))
end
local flat,measure,baseline
local out=assert(io.open('oscillators.bin','wb'))
local page,ix,next_frame,stop_frame=0,-1,650,-1
local origin
local masks={0xfff,0xfffe,0x1fff,0xffe0,0x1fff,0xffe0,0xfff0,0xfff0,0xff00,0xff00,0x1fff,0xffff}
local regs,banks,dirty,live,handles={},{},{},{},{}
for v=0,31 do regs[v]={};banks[v]=0;dirty[v]=0 end
local function packet(...)
 local p=main:read_u16(0xc00480)//2
 for _,b in ipairs({...}) do main:write_u8(0xc00000+p,b);p=(p+1)&1023 end
 main:write_u16(0xc00480,2*p)
end
local function emit(when,slot,reg,value)
 out:write(string.pack('<I4BBI2',when,slot,reg,value))
end
handles[#handles+1]=en:install_write_tap(0x300000,0x30003f,'instrument_bank',function(a,v,k)
 local s=(a-0x300000)//2;banks[s]=banks[s]&~k|v&k end)
handles[#handles+1]=en:install_write_tap(0x200000,0x20001f,'instrument_es',function(a,v,k)
 local i=(a-0x200000)//2
 if i==15 then if k&255~=0 then page=v&127 end;return end
 if page>=32 or not masks[i+1] then return end
 local r=regs[page];local bits=k&masks[i+1];local old=r[i]
 local val=(old or 0)&~bits|v&bits;r[i]=val
 if i==10 or i==11 then dirty[page]=dirty[page]|(i==10 and bits<<16 or bits) end
 if issued and i==0 and val&3==0 and dirty[page]==0x1fffffff then
  -- One scalar: latency from the unmodified EN sequence command to its
  -- first oscillator attack. No notes, timestamps or PCM are copied.
  local clock=assert(io.open('attack_clock.bin','wb'))
  clock:write(string.pack('<I4',(m.time:as_double()-issued)*44100//1));clock:close()
  issued=nil
 end
 if ix==count then
  if i==0 and val&3==0 and dirty[page]==0x1fffffff then flat=page end
  if measure and page==flat and i==8 and old~=val then
   fade:write(string.pack('<I4B',(m.time:as_double()-measure)*44100//1,val>>8))
  end
  return
 end
 if stop_frame<0 then return end
 if i==0 and val&3==0 and dirty[page]==0x1fffffff then
  local t=m.time:as_double()
  if not origin then origin=t end
  local at=(t-origin)*29761//1
  emit(at,page,12,banks[page])
  for n=1,11 do emit(at,page,n,r[n]) end
  emit(at,page,0,val)
  live[page]=true;dirty[page]=0
 elseif live[page] and old~=val and i<=9 then
  local t=(m.time:as_double()-origin)*29761
  emit(t//1,page,i,val)
  if i==0 and val&3~=0 then live[page]=nil end
 end
end)
handles[#handles+1]=emu.add_machine_frame_notifier(function()
 local f=screen:frame_number()
 if f==600 then
  cpu.state['SR'].value=0x2700
  main:write_u16(0x400000,0x60fe);cpu.state['PC'].value=0x400000
 end
 if probe~=0 then
  if f==610 then
   for s=0,31 do dirty[s]=0 end
   issued=m.time:as_double();packet(3,0x81,seq,4,0x86,seq,vol)
  end
  if f==627 then packet(3,0x82,seq) end
 end
 if f==640 then
  en:write_direct_u32(0xc20008+4*seq,0x10000) -- private test score at C30000
  assert(en:read_u32(0xc20008+4*seq)==0x10000)
 end
 if f>=600 then main:write_u32(0x4a0000,0) end -- cabinet watchdog
 if ix==count then
  if f==next_frame+35 then
   baseline=regs[flat][8]>>8;measure=m.time:as_double();fade:write(string.pack('<I4B',0,baseline))
   packet(7,0x89,0x2c,from,to,dwell,fine)
  -- C12a46/C12fcc: 89 owns a Q8 ramp and signed step in the
  -- addressed sequence record. 9E lasts longer than the old flat probe.
  elseif measure and en:read_u8(0x5e5c+0x28*0x2c+0x20)==to
      and en:read_u16(0x5e5c+0x28*0x2c+0x22)==0 then
   fade:close();out:close();keys:close();m:exit()
  end
  return
 end
 if f==stop_frame then
  assert(origin,'no oscillator attack for probe '..ix)
  emit((m.time:as_double()-origin)*29761//1,255,255,0)
  packet(3,0x82,seq);stop_frame=-1;next_frame=f+9
 elseif f==next_frame then
  ix=ix+1
  if ix==count then
   if fade then packet(3,0x81,0x2c,4,0x86,0x2c,from) else out:close();keys:close();m:exit() end
   return
  end
  local bytes,frames=string.unpack('>I2I2',keys:read(4))
  local data=keys:read(bytes)
  for n=1,bytes,2 do en:write_direct_u16(0xc30000+n-1,string.unpack('>I2',data,n)) end
  for s=0,31 do live[s]=nil;dirty[s]=0 end
  origin=nil;stop_frame=f+frames;packet(3,0x81,seq,4,0x86,seq,vol)
 end
end)
_G.ic94_patch_bench=handles

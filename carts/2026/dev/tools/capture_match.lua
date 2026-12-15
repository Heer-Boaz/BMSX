-- Cold-boot screen, ball-task words and ES5505 observations. Input here is
-- physical only. Explicit comparison fixtures live in the debugger script;
-- the default route never changes a score, audio command or work-RAM word.
local m = manager.machine
local ic94=m.system.name=='intcup94'
assert(ic94 or m.system.name=='pwrgoal')
-- Addresses are per title, not a purported common game-state layout.
local ball,px,py,pz,ps,pd,pv,owner,camera
if ic94 then ball,px,py,pz,ps,pd,pv,owner,camera=0x410b68,8,10,12,4,6,0x18,0x411ab4,0x411916
else ball,px,py,pz,ps,pd,pv,owner,camera=0x413b48,6,8,10,0x22,0x20,0x2c,0x411b8a,0x40fc2a end
local screen, out = m.screens[':screen'], os.getenv('IC94_OUT')
local ram = m.devices[':maincpu'].spaces.program
local snd = m.devices[':taito_en:audiocpu'].spaces.program
local controls = {coin={'EEPROMIN',16},start={'IN.0',0x1000},a={'IN.0',1},b={'IN.0',2},right={'IN.1',8},left={'IN.1',4},up={'IN.1',1},down={'IN.1',2}}
local events = {{1050,'coin',1},{1054,'coin',0},{1300,'start',1},{1310,'start',0},
    {1600,'start',1},{1610,'start',0},{1800,'a',1},{1810,'a',0},
    {2100,'a',1},{2110,'a',0},{2400,'a',1},{2410,'a',0}}
local route = os.getenv('IC94_ROUTE')
local movement = route ~= 'idle' and route ~= 'title'
if route=='title' then
    events={{2190,'coin',1},{2194,'coin',0}}
elseif route=='touch-far' then
    events[#events+1]={2840,'up',1};events[#events+1]={3370,'up',0}
elseif route=='corner' then
    for _,e in ipairs({{2840,'left',1},{2840,'up',1},{2920,'up',0},{3600,'left',0}}) do events[#events+1]=e end
elseif route=='flank' or route=='flank-shot' or route=='wide-shot' or route=='touch-us' or route=='touch-aim' then
    -- Physical USA run. France's keeper receives the ball in round one;
    -- nothing reads a position to choose or trigger this shot.
    local home_throw=route=='touch-us' or route=='touch-aim'
    local cut=home_throw and 2864 or 2880
    local bend=home_throw and 2928 or 2944
    local straight=home_throw and 2936 or 2968
    for _,e in ipairs({{2840,'right',1},{2840,'down',1},{cut,'down',0},{bend,'up',1},
        {straight,'up',0}}) do events[#events+1]=e end
    local shot=route=='flank' and {{3795,'a',1},{3798,'a',0},{3798,'right',0}}
        or {{3819,'up',1},{3820,'a',1},{3824,'a',0},{3824,'right',0},{3824,'up',0}}
    if route=='wide-shot' then shot={{3802,'down',1},{3812,'a',1},{3816,'a',0},{3816,'right',0},{3816,'down',0}}
    elseif route=='touch-us' then shot={{3930,'right',0}}
    elseif route=='touch-aim' then shot={{3860,'b',1},{3864,'b',0},{3865,'right',0}} end
    for _,e in ipairs(shot) do events[#events+1]=e end
elseif movement then
    events[#events+1]={2895,'right',1}
    if route=='shoot' or route=='pass' then
        local button=route=='shoot' and 'a' or 'b'
        events[#events+1]={2896,button,1}; events[#events+1]={2901,button,0}
    end
    events[#events+1]={2955,'right',0}
end
local service=os.getenv('IC94_SERVICE')
if service and service~='timeout' then
    local at=tonumber(os.getenv('IC94_INPUT_FRAME'))
    local button=service=='throw' and 'b' or 'a'
    local aim=os.getenv('IC94_AIM')
    if aim~='neutral' then events[#events+1]={at,aim,1} end
    events[#events+1]={at,button,1};events[#events+1]={at+5,button,0}
    if aim~='neutral' then events[#events+1]={at+5,aim,0} end
end
local inputs = assert(io.open(out..'/inputs.csv','w')); inputs:write('frame,control,pressed\n')
local frames = assert(io.open(out..'/frames.csv','w'))
frames:write('frame,tick,ball_flags,x,y,z,speed,heading,vz,owner,tilt,height,focal,scroll_x,scroll_y\n')
local audio = assert(io.open(out..'/voices.csv','w'))
audio:write('frame,voice,bank,frequency,start_raw9,end_raw9,acc_raw9,control\n')
local fields={}; for k,v in pairs(controls) do fields[k]=m.ioport.ports[':'..v[1]]:field(v[2]) end
local handles, regs, banks, accwrites = {}, {}, {}, {}
for v=0,31 do regs[v]={}; banks[v]=0; accwrites[v]=0 end
local page = snd:read_u16(0x20001e) & 0x7f
-- Observe the real sound CPU's writes. As in the M19 audio reader, only count a
-- note with a fully programmed accumulator, not a control/volume update.
local valid={[0]=0xfff,[1]=0xfffe,[2]=0x1fff,[3]=0xffe0,[4]=0x1fff,[5]=0xffe0,[10]=0x1fff,[11]=0xffff}
handles[#handles+1]=snd:install_write_tap(0x300000,0x30003f,'ic94_bank',function(off,value,mask)
    local v=(off-0x300000)//2
    banks[v]=(banks[v]&~mask)|(value&mask)
end)
handles[#handles+1]=snd:install_write_tap(0x200000,0x20001f,'ic94_es',function(off,value,mask)
    local i=(off-0x200000)//2
    if i==15 then if mask&255~=0 then page=value&127 end;return end
    if page>=64 or (page>=32 and i~=0) or not valid[i] then return end
    local v=page&31; local r=regs[v]
    local bits=valid[i]&mask
    r[i]=((r[i] or 0)&~bits)|(value&bits)
    if i==10 or i==11 then accwrites[v]=accwrites[v]|(bits<<(i==10 and 16 or 0)) end
    if i==0 and r[0]&3==0 then
        if accwrites[v]==0x1fffffff and r[1] and r[2] and r[3] and r[4] and r[5] then
            audio:write(string.format('%d,%d,%d,%d,%d,%d,%d,%d\n',screen:frame_number(),v,banks[v],r[1],
                (r[2]<<16)|r[3],(r[4]<<16)|r[5],(r[10]<<16)|r[11],r[0]))
        end
        accwrites[v]=0
    end
end)
local function picture(f)
    local err=screen:snapshot(string.format('%s/%05d.png',out,f));assert(not err,tostring(err))
end
local take={[1400]=true,[2300]=true,[2400]=true,[2480]=true,[2580]=true,[2600]=true,[2700]=true,[2800]=true,[2900]=true,[2955]=true,[3050]=true,[3200]=true,[3400]=true}
if route=='title' then take={[2160]=true,[2180]=true,[2230]=true,[2290]=true} end
local function dump(f)
    local file=assert(io.open(string.format('%s/%05d-workram.bin',out,f),'wb'))
    file:write(ram:read_range(0x400000,0x41ffff,8));file:close()
end
-- Separate observables, private analysis only. The cartridge neither
-- imports these records nor loads a match snapshot.
local duel
if ic94 and movement and os.getenv('IC94_TRACE')=='1' then
    duel=assert(io.open(out..'/duel.csv','w'))
    duel:write('tick,slot,x,y,z,facing,target,dist,ball_angle,selected,rng,ref_x,ref_y,ref_face\n')
end
local outlet, first_out
if os.getenv('IC94_OUT_PLAY')=='1' then
    outlet=assert(io.open(out..'/setpiece.csv','w'))
    outlet:write('tick,slot,x,y,z,facing,flags,task,command,ready,walk,role,selected,rng,clock,fraction,stop,spot_x,spot_y,banner,tracking,offset_x,offset_y,target,ball_flags,owner,land_x,land_y,land_ticks,activity\n')
end
local restart
if os.getenv('IC94_RESTART')=='1' then
    restart=assert(io.open(out..'/restart.csv','w'))
    restart:write('tick,slot,x,y,z,facing,flags,task,selected,rng,tilt,focus,panx,pany,ball_x,ball_y,ball_flags,owner,kind,ready,aimx,aimy,screenx,screeny\n')
end
local shootout=os.getenv('IC94_PK')
local pk_fields={'up','left','right','a'}
local pk_held=0
local finish=os.getenv('IC94_FINISH')
local finish_frame,result
if finish then
    result=assert(io.open(out..'/result.csv','w'))
    result:write('frame,tick,clock,fraction,us,fr,banner,round,rng,ball_flags,x,y,z,who,panx,pany\n')
end
local attack = os.getenv('IC94_ATTACK')=='1'
local goal, event, last, stop = nil, 1, 0, attack and 3730 or (movement and 3400 or 12000)
if route=='title' then stop=2300 end
if os.getenv('IC94_STOP') then stop=tonumber(os.getenv('IC94_STOP')) end
local stadium_frames,screen_scroll
if os.getenv('IC94_STADIUM')=='1' then
    stadium_frames=({right={[2956]=true,[3904]=true},['wide-shot']={[3863]=true},['touch-far']={[3315]=true,[3548]=true,[4241]=true}})[route]
    stop=route=='touch-far' and 4241 or (route=='wide-shot' and 3863 or 3904)
    screen_scroll={}
    handles[#handles+1]=ram:install_write_tap(0x660000,0x66000f,'stadium_scroll',function(off,value,mask)
        screen_scroll[off]=((screen_scroll[off] or 0)&~mask)|(value&mask)
    end)
end
handles[#handles+1]=emu.add_machine_frame_notifier(function()
    local f=screen:frame_number()
    if f==1000 and os.getenv('IC94_TRACE')=='1' then m.debugger.visible_cpu=m.devices[':maincpu'];m.debugger.execution_state='stop' end
    local tick=ram:read_u16(0x408114)
    if duel and (tick==0x94d or (tick>=0xa40 and tick<=(attack and 0xd7f or 0xac0))) then
        local selected=(ram:read_u32(0x410e90)-0x40f568)//256
        for slot=0,21 do
            local a=0x40f568+slot*256
            duel:write(string.format('%d,%d,%d,%d,%d,%d,%d,%d,%d,%d,%d,%d,%d,%d\n',tick,slot,
                ram:read_u16(a+8),ram:read_u16(a+10),ram:read_u16(a+12),ram:read_u16(a+6),ram:read_u16(a+0x42),
                ram:read_u16(a+0x82),ram:read_u16(a+0x80),selected,ram:read_u16(0x40e85c),
                ram:read_u16(0x410c70),ram:read_u16(0x410c72),ram:read_u16(0x410c6e)))
        end
    end
    local flags=ram:read_u16(ball)
    if f>=(ic94 and 2500 or 2300) then
        frames:write(string.format('%d,%d,%d,%d,%d,%d,%d,%d,%d,%d,%d,%d,%d,%d,%d\n',f,ram:read_u16(0x408114),flags,
            ram:read_u16(ball+px),ram:read_u16(ball+py),ram:read_u16(ball+pz),ram:read_u16(ball+ps),
            ram:read_u16(ball+pd),ram:read_u32(ball+pv),ram:read_u32(owner),ram:read_u16(camera),
            ram:read_u16(camera+2),ram:read_u16(camera+4),ram:read_u16(0x408144),ram:read_u16(0x40813c)))
        -- 94: 7dbe; 2.5O: recovered_field.c goal gate. The shot and celebration continue on their own.
        if not goal and f>(ic94 and 2900 or 2500) and flags&0x80~=0 and last&0x80==0 then
            goal=f
            for _,offset in ipairs({0,15,30,60,90,120,150,180,210,240,270,300,360,420,480,540,600}) do take[f+offset]=true end
            if not movement and not finish then stop=f+600 end
        end
    end
    if restart and goal and f<=goal+1500 then
        local selected=(ram:read_u32(0x410e90)-0x40f568)//256
        for slot=0,21 do
            local a=0x40f568+slot*256
            restart:write(table.concat({tick,slot,ram:read_u16(a+8),ram:read_u16(a+10),ram:read_u16(a+12),
                ram:read_u16(a+6),ram:read_u16(a),ram:read_u16(a+0x1e),selected,ram:read_u16(0x40e85c),
                ram:read_u16(camera),ram:read_u16(camera+4),ram:read_u16(0x408144),ram:read_u16(0x40813c),
                ram:read_u16(ball+8),ram:read_u16(ball+10),flags,ram:read_u32(owner),ram:read_u8(0x4127d1),
                ram:read_u8(0x4127e2),ram:read_u16(0x4127dc),ram:read_u16(0x4127de),
                ram:read_u16(a+0x38),ram:read_u16(a+0x3a)},','),'\n')
        end
    end
    if outlet and f>2800 and not first_out and flags&0x60~=0 and last&0xe0==0 then
        first_out=f
        for offset=0,600,15 do take[f+offset]=true end
    end
    if outlet and first_out and f<=first_out+770 then
        for slot=0,21 do
            local a=0x40f568+slot*256
            outlet:write(table.concat({tick,slot,ram:read_u16(a+8),ram:read_u16(a+10),ram:read_u16(a+12),
                ram:read_u16(a+6),ram:read_u16(a),ram:read_u16(a+0x1e),ram:read_u16(a+0x16),ram:read_u8(a+0x27),
                ram:read_u16(a+0x2c),ram:read_u16(a+0x14),(ram:read_u32(0x410e90)-0x40f568)//256,ram:read_u16(0x40e85c),
                ram:read_u16(0x411f06),ram:read_u8(0x411f08),ram:read_u16(0x411d5a),ram:read_u16(0x411b02),ram:read_u16(0x411b04),
                ram:read_u16(0x4127c8),ram:read_u8(0x411d48),ram:read_u16(0x411d3e),ram:read_u16(0x411d40),ram:read_u32(0x411d42),
                flags,ram:read_u32(owner),ram:read_u16(0x411abc),ram:read_u16(0x411abe),ram:read_u16(0x411ac0),ram:read_u16(a+0x1c)},','),'\n')
        end
    end
    if finish and f>3300 then
        local clock=ram:read_u16(0x411f06)
        if not finish_frame and clock==0 then
            finish_frame=f;stop=f+(shootout and 11300 or 2400)
            if shootout then for n=1800,8000,240 do take[f+n]=true end end
            for n=0,1800,30 do take[f+n]=true end
            if finish=='retry' or finish=='normal' or finish=='credit' then
                events[#events+1]={f+340,'coin',1};events[#events+1]={f+345,'coin',0}
                if finish~='credit' then
                    events[#events+1]={f+400,'start',1};events[#events+1]={f+410,'start',0}
                    if finish=='normal' then
                        events[#events+1]={f+480,'down',1};events[#events+1]={f+485,'down',0}
                        events[#events+1]={f+500,'a',1};events[#events+1]={f+505,'a',0}
                    end
                end
            elseif finish=='skip' then
                for n=260,360,4 do events[#events+1]={f+n,'a',1};events[#events+1]={f+n+2,'a',0} end
            end
        end
        if clock<3 or finish_frame then
            result:write(table.concat({f,tick,clock,ram:read_u8(0x411f08),ram:read_u16(0x410e68),ram:read_u16(0x410e70),
                ram:read_u16(0x4127c8),ram:read_u16(0x40f55c),ram:read_u16(0x40e85c),flags,
                ram:read_u16(ball+8),ram:read_u16(ball+10),ram:read_u16(ball+12),ram:read_u32(owner),
                ram:read_u16(0x408144),ram:read_u16(0x40813c)},','),'\n')
        end
    end
    last=flags
    if stadium_frames and stadium_frames[f] then
        local prefix=string.format('%s/%05d',out,f)
        picture(f)
        local h=assert(io.open(prefix..'.ctrl','wb'))
        for a=0x660000,0x66000c,4 do h:write(string.pack('>I4',screen_scroll[a])) end
        h:close()
        for _,span in ipairs({{'pf',0x610000,0x8000},{'line',0x620000,0x10000},{'pal',0x440000,0x8000}}) do
            h=assert(io.open(prefix..'.'..span[1],'wb'))
            h:write(ram:read_range(span[2],span[2]+span[3]-1,8));h:close()
        end
    end
    if take[f] then picture(f); if f==2800 or f==2955 or f==goal then dump(f) end end
    if shootout=='played' and finish_frame and f>finish_frame+1050 then
        local pressed=0
        if ram:read_u8(0x4128ca)~=0 then
            if ram:read_u16(0x4128c6)&1==0 then
                pressed=1
                if ram:read_u8(0x4128cb)==0 and ram:read_u16(0x4128be)==0x6a then pressed=9 end
            else
                local vx=ram:read_u32(0x410b88)
                if vx~=0 then pressed=vx<0x80000000 and 2 or 4 end
            end
        end
        if pressed~=pk_held then
            for i,key in ipairs(pk_fields) do
                local bit=1<<(i-1)
                if (pressed~pk_held)&bit~=0 then
                    local down=pressed&bit~=0 and 1 or 0
                    fields[key]:set_value(down);inputs:write(string.format('%d,%s,%d\n',f,key,down))
                end
            end
            pk_held=pressed
        end
    end
    local e=events[event]
    while e and f==e[1] do
        fields[e[2]]:set_value(e[3]);inputs:write(table.concat(e,',')..'\n');event=event+1;e=events[event]
    end
    if f==stop then
        local done=assert(io.open(out..'/complete.csv','w')); done:write('mame,last_frame,first_goal_flag\n',emu.app_version(),',',f,',',goal or '', '\n');done:close()
        if result then result:close() end;inputs:close();frames:close();audio:close();if duel then duel:close() end;if restart then restart:close() end;if outlet then outlet:close() end;m:exit()
    end
end)
_G.intcup94_observation=handles

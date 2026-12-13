"""Read the 2.2O keeper/ball publications, not a reconstruction of their motion."""
SPANS = {'high': (0xe19, 0xf96, 3947), 'low': (0x19b0, 0x1b42, 6950), 'air': (0xc51, 0xdca, 3518), 'france': (0xdfe,0xef4,4020)}

def observe(case, release, aim, out, env, command):
    start, end, frame = SPANS[case]
    env.update(QT_QPA_PLATFORM='offscreen', IC94_TRACE='1', IC94_SERVICE=release,
               IC94_AIM=aim, IC94_INPUT_FRAME=str(frame), IC94_STOP=str(end+240))
    span = f'w@408114>={start:x} && w@408114<={end:x}'
    actor='410a68' if case=='france' else '40ff68'
    k = span + ' && a2=='+actor
    spec = ['focus maincpu', 'g']
    def probe(pc, cond, tag, fields):
        spec.append(f'bpset {pc:x},({cond}),{{printf "{tag}'+(' %X'*(len(fields)+1))+
                    r'\n",w@408114,'+','.join(fields)+';g}')
    probe(0x1354e,k,'KEEP',['d2','d3','d4','w@(a2+6)','w@(a2+58)','d@(a2+44)','d@(a2+48)',
                            'w@(a2+16)','w@411d5a','w@408144','w@40813c','w@411d3e','b@411d48','w@(a2+2c)'])
    probe(0x2f7a,k,'DRAW',['d0&ffff','a0&ffff'])
    probe(0x7cac,span,'BALL',['d2','d3','d4','d@410b80'])
    for pc in (0x7b90,0x12002,0x1217e,0x123b2,0x1261e,0x12726,0x12956,0x852a,0x846a,0x12a34):
        probe(pc,span,'ISSUE',['pc','a2','w@410b68','w@40e85c','w@(a2+16)'])
    probe(0x13640,span+' && a2>=40f568 && a2<=410968','PLACE',['a2','d0','d1','d2','d3','w@(a2+6)'])
    probe(0x1fbc,span,'ROLL',['a2','d@sp','w@40e85c'])
    probe(0x16bfa,span,'CAM',['a2','w@(a6+10)','w@(a6+12)','w@(a6+14)','d@(a6+4)','d@(a6+8)'])
    if case=='high' and release=='throw' and aim=='neutral':
        # The input to 2f1d2 includes one shared RNG word. 13640 receives
        # its computed destination; it is EXPECTED, not supplied to BLua32.
        probe(0x2f1d2,span+' && d@sp==2f0ea','LANE',
              ['a2','w@40e85c','w@(a2+84)','w@(a2+2c)','w@(a2+8)','w@(a2+a)','w@(a2+6)','w@412924','w@412926'])
        probe(0xbcaa,span,'STEP',['a2','w@(a2+8)','w@(a2+a)','w@(a2+6)'])
        probe(0x9e9e,span,'READY',['a2','w@(a2+8)','w@(a2+a)','w@(a2+6)'])
    if case=='air':
        # The same French shot as in --trace-attack. Just one word before
        # 758e; force neither a catch nor a pose, trajectory or release.
        spec.append('bpset 11ff8,w@408114==c63,{do w@40e85c=3;g}')
    spec += ['g','quit']
    path=out/'probe.debug'
    path.write_text('\n'.join(spec)+'\n')
    command.extend(['-debug','-debugger','qt','-debugscript',str(path),'-debuglog'])

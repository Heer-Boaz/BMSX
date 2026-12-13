"""Compare the two machines' captured output in the BMSX's 5-bit RGB space."""
from argparse import ArgumentParser
from pathlib import Path
import struct
from PIL import Image

p=ArgumentParser(description=__doc__)
for name in ('loss','win','native_end','guest_result','hud'): p.add_argument(name,type=Path)
p.add_argument('--credit-panels',nargs=2,type=Path,metavar=('MAME','NATIVE'),
               help='Original coin-without-Start route and the native credit_panel_frames timeline.')
args=p.parse_args()
def picture(p,guest=False):
    im=Image.open(p).convert('RGB')
    if guest: im=im.crop((0,8,320,232))
    return im.point([c&248 for c in range(256)]*3)

def check(label,a,b,box,mask=None):
    a=a.crop(box);b=b.crop(box)
    visible=0;ok=0
    l=a.tobytes();r=b.tobytes()
    for i in range(a.width*a.height):
        if mask is None or mask[i]:
            visible+=1;ok+=(l[3*i:3*i+3]==r[3*i:3*i+3])
    print(f'{label}: {ok}/{visible}')
    assert ok==visible

def native(frame): return picture(args.native_end/'screenshots'/f'frame_{frame:05d}.png',True)
def original(frame): return picture(args.loss/f'{frame:05d}.png')
# Count all opaque pens, but not the different pitches underneath the two HUDs.
hud=args.hud.read_bytes()
atlas=hud[-65536:]
def panel(ids,count,face=False):
    mask=bytearray(48*32)
    if face:
        captain = Path(__file__).resolve().parents[2]/'res/img/captains/0'
        idle, = captain.glob('captain_0_idle@*.png')
        with Image.open(idle) as portrait:
            mask[:]=portrait.convert('RGBA').getchannel('A').tobytes()
        mask[:]=bytes(bool(alpha) for alpha in mask)
    for id,y0 in ids:
        uv,_,size=struct.unpack_from('<HHI',hud,8*id)
        w,h=size&65535,size>>16
        for y in range(h):
            start=uv+y*256
            for x,pen in enumerate(atlas[start:start+w]):
                if pen: mask[(y+y0)*48+x]=1
    assert sum(mask)==count
    return mask

check('P1 face and border',original(3050),native(325),(0,16,48,48),panel([(28,0)],1380,face=True))
check('P2 panel and INSERT COIN',original(3050),native(325),(272,16,320,48),panel([(27,0),(29,8)],1468))
check('waiting referee, inner panel',original(10920),native(7400),(112,64,208,128))
check('full PIC coin sign',original(10920),native(7400),(69,137,256,150))
check('watch bezel',original(10920),native(7400),(136,161,184,172))
check('stopped watch including digits',original(12150),native(8400),(144,176,176,192))
check('GAME OVER',original(12360),native(9000),(0,0,320,224))
check('winning card (controlled scores on both machines)',picture(args.win/'11070.png'),
      picture(args.guest_result/'frame_00001.png',True),(0,0,320,224))

if args.credit_panels:
    arcade,guest=args.credit_panels
    for label,original_frame,guest_frame in [('CREDIT 01',11250,295),('PUSH START',11850,325)]:
        check(label,picture(arcade/f'{original_frame:05d}.png'),
              picture(guest/'screenshots'/f'frame_{guest_frame:05d}.png',True),(273,24,319,40))

"""Editable HUD images and shootout overlays. The actual field actors remain sprites."""
import struct

from field_hud import char_panel


def export_hud(art):
    export_special_menu(art)
    rom = art.rom
    art.save('hud', 'goal_zoom', 'hud_goal', *art.rectangle(0x384f8), art.palette(0x33356+32*0x58))
    scores = art.banks[0x103]
    for i,k in enumerate(rom[0x1dc2c:0x1dc36]):
        tiles = [struct.unpack_from('>H',rom,0x37112+2*(2*k+10*y+x))[0] for y in range(3) for x in range(2)]
        art.save('hud', 'hud', f'hud_score_{i}', *art.playfield(2,3,tiles), scores)
    clock = art.palette(0x33356+32*0x70)
    for i,tile in enumerate(struct.unpack_from('>11H',rom,0x371ba)):
        name = f'hud_clock_{i}' if i<10 else 'hud_colon'
        art.save('hud', 'hud', name, *art.playfield(1,1,[tile]), clock)

    # The field uses a three-frame billow, distinct from the menu emblem.
    for team in range(40):
        for phase,ptr in enumerate(struct.unpack_from('>3I',rom,0x1eafe+24*team)):
            art.save(f'hud/flags/{team}', f'flags_{team//10}', f'hud_flag_{team}_{phase}',
                     *art.rectangle(ptr), art.banks[0x106])

    art.save('hud', 'hud', 'hud_vacant', *art.rectangle(0x39e18), art.palette(0x337d6))
    for port in range(2):
        frame = struct.unpack_from('>14H',rom,0x1e24c+port*5*28)
        top = [[0]*6 for _ in range(2)]
        for y in range(2):
            top[y][5*port] = frame[y]
        w,h,pixels = char_panel(rom,top+[frame[2:8],frame[8:]])
        art.save('hud','hud',f'hud_seat_{port+1}',(w,h),pixels,art.banks[0x140+9*port])
    for name,ptr,count in (('select',0x1e8ba,1), ('insert',0x1e8c8,2),
                           ('start',0x1e8e3,2), ('credit',0x1e8f1,1), ('wait',0x1e8f8,1)):
        rows = [rom[p:p+6] for p in range(ptr,ptr+7*count,7)]
        w,h,pixels = char_panel(rom,rows,0x8200)
        art.save('hud','hud','hud_'+name,(w,h),pixels,art.banks[0x10b])
    for i,base in enumerate((0x1e836,0x1e84e)):
        words = struct.unpack_from('>12H',rom,base)
        w,h,pixels = char_panel(rom,[words[:6],words[6:]])
        art.save('hud','hud',f'hud_cursor_{i}',(w,h),pixels,art.banks[0x10b])
    # Player information uses the same glyphs in gold and in white.
    w,h,pixels = char_panel(rom,[range(c,c+20) for c in range(32,112,20)],0x8000)
    art.save('hud','hud','hud_font',(w,h),pixels,art.banks[0x10b])


def export_shootout(art):
    for name,graphic in (
        ('meter',0x15cc), ('board',0x15dd), ('first',0x15de), ('second',0x15df),
        ('opponent',0x15e0), ('computer',0x15e1), ('pair',0x15e6),
        ('scored',0x15e9), ('missed',0x15ea), ('unused',0x15eb),
        ('cpu',0x15f1), ('player_1',0x15f2), ('player_2',0x15f3),
        ('kick_1',0x1618), ('kick_2',0x1619), ('save_1',0x161c), ('save_2',0x161d),
    ):
        art.save('shootout','penalties','pk_'+name,*art.sprite(graphic))
    # One continuous fill and the brighter leading line at a new segment.
    _,fill,colors = art.sprite(0x15dc)
    art.save('shootout','penalties','pk_power',(16,112),fill*7,colors)
    _,tip,colors = art.sprite(0x15cd)
    art.save('shootout','penalties','pk_tip',(16,1),tip[-16:],colors)


def pack_net(rom, out):
    # 2c6f2: the three word streams per force are self-relative pointers
    # (frame, duration, net displacement). They advance together. Preserve
    # the terminal word read by 2c7a8 while the ball exits the net.
    base=0x2c898
    words=list(struct.unpack_from('>81H',rom,base))
    for j in range(3,15):
        words[j]=j+words[j]//2
    (out/'ic_net.bin').write_bytes(struct.pack('<81H',*words))


def export_special_menu(art):
    # 2dbc6 / 2dd7a. The board and its title occupy different PF banks;
    # the price column, buy-in and flashing selection are sprite composites.
    def save(name, *args):
        art.save('hud/special', 'special_menu', 'order_'+name, *args)

    save('board', *art.rectangle(0x39ace), art.palette(0x33356+32*0x5a))
    for port, ptr in enumerate((0x39b78, 0x39b8a, 0x39b80)):
        save(f'header_{port}', *art.rectangle(ptr), art.palette(0x33356+32*(0x5c,0x5e,0x64)[port]))
    save('buy',*art.rectangle(0x39bcc),art.palette(0x33356+32*0x5c))
    save('units',*art.rectangle(0x39bd4),art.palette(0x33356+32*0x5c))
    for port in range(2):
        save(f'seat_{port}',*art.rectangle(0x39bb4+port*6),art.palette(0x33356+32*0x6c))
    for i in (0,1,4):
        save(f'cursor_{i}', *art.sprite(0x162a+i))
    for i in (1,2,3,4,6):
        save(f'price_{i}', *art.sprite(0x162f+i))

    def text(name, rows):
        w,h,pixels = char_panel(art.rom,rows,0x8200)
        save(name,(w,h),pixels,art.palette(0x33356+32))

    text('time',[art.rom[0x2d68a:0x2d68e]])
    text('prompt',[art.rom[0x2dba6:0x2dbb5]])
    for i in range(7):
        p = 0x2e1e2+16*i
        text(f'active_{i}', [art.rom[p:p+6].ljust(10),art.rom[p+6:p+16]])

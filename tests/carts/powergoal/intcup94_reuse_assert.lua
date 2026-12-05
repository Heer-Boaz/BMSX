-- Two original MC68020 programs produced the same expected digests
-- (_ignore/tools/compare_logic.py in the intcup94 cart). Exercise the actual
-- Power Goal BLua32 owners, not a Lua approximation written for this test.
local field<const> = require('game/field')
local polar<const> = require('game/geometry').keeper_polar
local random<const> = require('game/random')
local projection<const> = require('game/projection')
local axes<const> = {0,1,16,63,64,511,512,0x1c00,0x7fff,0x8000,0x8001,0xffff}
local mix<const> = function(h,v) return (h ~ v)*0x1000193 end

bss ic_ground: word[224]
-- 2.2O at kickoff. 68e4..6a26 generated the first 211 entries on the
-- pitch; the remaining rows still contain earlier projection writes.
rodata ic_row_tail: word[] = {0x12415,0x121fd,0x11fe5,0x128ab,0x126a0,0x12495,0x1228a,0x12ab7,0x128b8,0x126b9,0x124ba,0x12e01,0x12c0f}
return {
    kind='unit',
    tests={
        quantized_facing = function()
            local h=0x811c9dc5
            local a<const> = {}
            for target=0,255 do
                for old=0,248,8 do
                    a.facing=old; field.turn(a,target)
                    h=mix(h,a.facing)
                end
            end
            assert(h==0x5b0b85c5)
        end,
        every_random_word = function()
            local h=0x811c9dc5
            local m<const> = {}
            for old=0,65535 do
                m.rng=old
                h=mix(h,random.advance(m))
            end
            assert(h==0x53f03c05)
        end,
        signed_short_table_direction_and_distance = function()
            local h=0x811c9dc5
            for i=1,#axes do for j=1,#axes do
                local angle<const>,dist<const> = polar(axes[i],axes[j])
                h=mix(mix(h,angle),dist)
            end end
            assert(h==0x6557a0af)
        end,
        international_cup_ground_projection = function()
            local h=0x811c9dc5
            for r=0,210 do ic_ground[r]=0x2dddd-551*r end
            for r=211,223 do ic_ground[r]=ic_row_tail[r-211] end
            local c<const> = {scroll_x=0,scroll_y=160,shake_x=0,shake_y=0,sin=0x5a82,cos=0x59f3,distance=120,
                focal=0x1580000,ground_factor=0xf1,slope=0xfdd9,rows=&ic_ground[0]}
            local xs<const>,ys<const> = {-7168,-1536,-257,0,257,1536,7168},{0,256,1536,2560,3712,4500,6100,7168}
            for i=1,#xs do for j=1,#ys do
                local scale<const>,x<const>,y<const> = projection.project(c,xs[i],ys[j],0)
                h=mix(mix(mix(h,scale),x),y)
            end end
            assert(h==0x0448cf8c)
        end,
    },
}

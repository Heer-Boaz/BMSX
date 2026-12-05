02B01E: 51ED 3BCA      sf      ($3bca,A5)
02B022: 08AA 0006 0001 bclr    #$6, ($1,A2)
02B028: 022D 0047 3B48 andi.b  #$47, ($3b48,A5)
02B02E: 08ED 0005 3B48 bset    #$5, ($3b48,A5)
02B034: 3B40 2EB8      move.w  D0, ($2eb8,A5)
02B038: 3B40 39B8      move.w  D0, ($39b8,A5)
02B03C: C342           exg     D1, D2
02B03E: 3B40 3B68      move.w  D0, ($3b68,A5)
02B042: 3B41 3B6A      move.w  D1, ($3b6a,A5)
02B046: 7000           moveq   #$0, D0
02B048: 3002           move.w  D2, D0
02B04A: 80C1           divu.w  D1, D0
02B04C: 3B40 1B88      move.w  D0, ($1b88,A5)
02B050: C0FC 00E0      mulu.w  #$e0, D0
02B054: E188           lsl.l   #8, D0
02B056: 2B40 3B74      move.l  D0, ($3b74,A5)
02B05A: 302D 3B68      move.w  ($3b68,A5), D0
02B05E: 4EB8 2062      jsr     $2062.w
02B062: 3B40 3B6C      move.w  D0, ($3b6c,A5)
02B066: 3B41 3B70      move.w  D1, ($3b70,A5)
02B06A: 4A2D 3BCA      tst.b   ($3bca,A5)
02B06E: 661A           bne     $2b08a
02B070: 302D 3B68      move.w  ($3b68,A5), D0
02B074: 3202           move.w  D2, D1
02B076: 4EB8 2062      jsr     $2062.w
02B07A: D06D 3B4E      add.w   ($3b4e,A5), D0
02B07E: D26D 3B50      add.w   ($3b50,A5), D1
02B082: 48AD 0003 1B84 movem.w D0-D1, ($1b84,A5)
02B088: 602A           bra     $2b0b4
02B08A: 302D 1B88      move.w  ($1b88,A5), D0
02B08E: E648           lsr.w   #3, D0
02B090: 4A2D 3BCA      tst.b   ($3bca,A5)
02B094: 6A02           bpl     $2b098
02B096: 4400           neg.b   D0
02B098: D06D 3B68      add.w   ($3b68,A5), D0
02B09C: 3202           move.w  D2, D1
02B09E: EC42           asr.w   #6, D2
02B0A0: 9242           sub.w   D2, D1
02B0A2: 4EB8 2062      jsr     $2062.w
02B0A6: D06D 3B4E      add.w   ($3b4e,A5), D0
02B0AA: D26D 3B50      add.w   ($3b50,A5), D1
02B0AE: 48AD 0003 1B84 movem.w D0-D1, ($1b84,A5)
02B0B4: 302D E860      move.w  (-$17a0,A5), D0
02B0B8: 0240 000F      andi.w  #$f, D0
02B0BC: 0640 0010      addi.w  #$10, D0
02B0C0: 7200           moveq   #$0, D1
02B0C2: 122A 004A      move.b  ($4a,A2), D1
02B0C6: D041           add.w   D1, D0
02B0C8: 3B40 3B86      move.w  D0, ($3b86,A5)
02B0CC: 426D 3B84      clr.w   ($3b84,A5)
02B0D0: 4E75           rts
02B0D2: 1B7C 00FF 3BCA move.b  #$ff, ($3bca,A5)
02B0D8: 600C           bra     $2b0e6
02B0DA: 1B7C 0001 3BCA move.b  #$1, ($3bca,A5)
02B0E0: 6004           bra     $2b0e6
02B0E2: 51ED 3BCA      sf      ($3bca,A5)
02B0E6: 3F3C 0068      move.w  #$68, -(A7)
02B0EA: 4EB8 1886      jsr     $1886.w
02B0EE: 548F           addq.l  #2, A7
02B0F0: 08AA 0006 0001 bclr    #$6, ($1,A2)
02B0F6: 08ED 0004 2DC9 bset    #$4, ($2dc9,A5)
02B0FC: 08ED 0004 38C9 bset    #$4, ($38c9,A5)
02B102: 022D 0047 3B48 andi.b  #$47, ($3b48,A5)
02B108: 08ED 0005 3B48 bset    #$5, ($3b48,A5)
02B10E: C342           exg     D1, D2
02B110: 3B40 3B68      move.w  D0, ($3b68,A5)
02B114: 3B41 3B6A      move.w  D1, ($3b6a,A5)
02B118: 7000           moveq   #$0, D0
02B11A: 3002           move.w  D2, D0
02B11C: 80C1           divu.w  D1, D0
02B11E: 3B40 1B88      move.w  D0, ($1b88,A5)
02B122: 7200           moveq   #$0, D1
02B124: 926D 3B52      sub.w   ($3b52,A5), D1
02B128: 4841           swap    D1
02B12A: 48C0           ext.l   D0
02B12C: 4C40 1801      divs.l  D0, D1; (2+)
02B130: C0FC 00E0      mulu.w  #$e0, D0
02B134: E188           lsl.l   #8, D0
02B136: D081           add.l   D1, D0
02B138: 2B40 3B74      move.l  D0, ($3b74,A5)
02B13C: 302D 3B68      move.w  ($3b68,A5), D0
02B140: 322D 3B6A      move.w  ($3b6a,A5), D1
02B144: 4EB8 2062      jsr     $2062.w
02B148: 3B40 3B6C      move.w  D0, ($3b6c,A5)
02B14C: 3B41 3B70      move.w  D1, ($3b70,A5)
02B150: 4A2D 3BCA      tst.b   ($3bca,A5)
02B154: 661A           bne     $2b170
02B156: 302D 3B68      move.w  ($3b68,A5), D0
02B15A: 3202           move.w  D2, D1
02B15C: 4EB8 2062      jsr     $2062.w
02B160: D06D 3B4E      add.w   ($3b4e,A5), D0
02B164: D26D 3B50      add.w   ($3b50,A5), D1
02B168: 48AD 0003 1B84 movem.w D0-D1, ($1b84,A5)
02B16E: 602A           bra     $2b19a
02B170: 302D 1B88      move.w  ($1b88,A5), D0
02B174: E648           lsr.w   #3, D0
02B176: 4A2D 3BCA      tst.b   ($3bca,A5)
02B17A: 6A02           bpl     $2b17e
02B17C: 4400           neg.b   D0
02B17E: D06D 3B68      add.w   ($3b68,A5), D0
02B182: 3202           move.w  D2, D1
02B184: EC42           asr.w   #6, D2
02B186: 9242           sub.w   D2, D1
02B188: 4EB8 2062      jsr     $2062.w
02B18C: D06D 3B4E      add.w   ($3b4e,A5), D0
02B190: D26D 3B50      add.w   ($3b50,A5), D1
02B194: 48AD 0003 1B84 movem.w D0-D1, ($1b84,A5)
02B19A: 302D E860      move.w  (-$17a0,A5), D0
02B19E: 0240 000F      andi.w  #$f, D0
02B1A2: 0640 0012      addi.w  #$12, D0
02B1A6: 7200           moveq   #$0, D1
02B1A8: 122A 004A      move.b  ($4a,A2), D1
02B1AC: D041           add.w   D1, D0
02B1AE: 3B40 3B86      move.w  D0, ($3b86,A5)
02B1B2: 426D 3B84      clr.w   ($3b84,A5)
02B1B6: 4E75           rts
02B1B8: 022D 0047 3B48 andi.b  #$47, ($3b48,A5)
02B1BE: 08ED 0005 3B48 bset    #$5, ($3b48,A5)
02B1C4: 3B40 3B68      move.w  D0, ($3b68,A5)
02B1C8: 3B42 3B6A      move.w  D2, ($3b6a,A5)
02B1CC: 7400           moveq   #$0, D2
02B1CE: 3401           move.w  D1, D2
02B1D0: 4EB8 2062      jsr     $2062.w
02B1D4: D06D 3B4E      add.w   ($3b4e,A5), D0
02B1D8: D26D 3B50      add.w   ($3b50,A5), D1
02B1DC: 48AD 0003 1B84 movem.w D0-D1, ($1b84,A5)
02B1E2: 302D 3B68      move.w  ($3b68,A5), D0
02B1E6: 322D 3B6A      move.w  ($3b6a,A5), D1
02B1EA: 4EB8 2062      jsr     $2062.w
02B1EE: 3B40 3B6C      move.w  D0, ($3b6c,A5)
02B1F2: 3B41 3B70      move.w  D1, ($3b70,A5)
02B1F6: 302D 3B6A      move.w  ($3b6a,A5), D0
02B1FA: 84C0           divu.w  D0, D2
02B1FC: 3B42 1B88      move.w  D2, ($1b88,A5)
02B200: 7000           moveq   #$0, D0
02B202: 906D 3B52      sub.w   ($3b52,A5), D0
02B206: 4840           swap    D0
02B208: 48C2           ext.l   D2
02B20A: 4C42 0800      divs.l  D2, D0; (2+)
02B20E: C4FC 00E0      mulu.w  #$e0, D2
02B212: E18A           lsl.l   #8, D2
02B214: D082           add.l   D2, D0
02B216: 2B40 3B74      move.l  D0, ($3b74,A5)
02B21A: 3B7C FFFF 3B86 move.w  #$ffff, ($3b86,A5)
02B220: 426D 3B84      clr.w   ($3b84,A5)
02B224: 51ED 3BCA      sf      ($3bca,A5)
02B228: 4E75           rts
02B22A: 7000           moveq   #$0, D0
02B22C: 4A6D 3B48      tst.w   ($3b48,A5)
02B230: 6A12           bpl     $2b244
02B232: B5ED 1B8A      cmpa.l  ($1b8a,A5), A2
02B236: 674C           beq     $2b284
02B238: 70FF           moveq   #-$1, D0
02B23A: 206D 1B8A      movea.l ($1b8a,A5), A0
02B23E: 08A8 0006 0001 bclr    #$6, ($1,A0)
02B244: 022D 0087 3B48 andi.b  #$87, ($3b48,A5)
02B24A: 08ED 0007 3B48 bset    #$7, ($3b48,A5)
02B250: 0812 0000      btst    #$0, (A2)
02B254: 6706           beq     $2b25c
02B256: 08ED 0006 3B48 bset    #$6, ($3b48,A5)
02B25C: 08EA 0006 0001 bset    #$6, ($1,A2)
02B262: 2B4A 1B8A      move.l  A2, ($1b8a,A5)
02B266: 4EB9 0000 68C8 jsr     $68c8.l
02B26C: 2B4A 1B8E      move.l  A2, ($1b8e,A5)
02B270: 3B7C FFFF 3B86 move.w  #$ffff, ($3b86,A5)
02B276: 3B7C FFFF 1B88 move.w  #$ffff, ($1b88,A5)
02B27C: 426D 3B84      clr.w   ($3b84,A5)
02B280: 51ED 3BCA      sf      ($3bca,A5)
02B284: 4A40           tst.w   D0
02B286: 4E75           rts
02B288: 4A6D 3B48      tst.w   ($3b48,A5)
02B28C: 6A1A           bpl     $2b2a8
02B28E: B5ED 1B8A      cmpa.l  ($1b8a,A5), A2
02B292: 6614           bne     $2b2a8
02B294: 08AA 0006 0001 bclr    #$6, ($1,A2)
02B29A: 022D 0047 3B48 andi.b  #$47, ($3b48,A5)
02B2A0: 426D 3B84      clr.w   ($3b84,A5)
02B2A4: 51ED 3BCA      sf      ($3bca,A5)
02B2A8: 4E75           rts
02B2AA: 4CAA 0007 0006 movem.w ($6,A2), D0-D2
02B2B0: 162A 0001      move.b  ($1,A2), D3
02B2B4: 422A 0001      clr.b   ($1,A2)
02B2B8: 0C40 1C00      cmpi.w  #$1c00, D0
02B2BC: 6E00 000A      bgt     $2b2c8
02B2C0: 0C40 E400      cmpi.w  #-$1c00, D0
02B2C4: 6C00 03DC      bge     $2b6a2
02B2C8: 0803 0005      btst    #$5, D3
02B2CC: 6600 01C8      bne     $2b496
02B2D0: 0C41 0D00      cmpi.w  #$d00, D1
02B2D4: 6500 0176      bcs     $2b44c
02B2D8: 0C41 1300      cmpi.w  #$1300, D1
02B2DC: 6200 016E      bhi     $2b44c
02B2E0: 0C42 0280      cmpi.w  #$280, D2
02B2E4: 6200 0166      bhi     $2b44c
02B2E8: 0803 0002      btst    #$2, D3
02B2EC: 6708           beq     $2b2f6
02B2EE: 08EA 0002 0001 bset    #$2, ($1,A2)
02B2F4: 6014           bra     $2b30a
02B2F6: 0C41 0D30      cmpi.w  #$d30, D1
02B2FA: 6530           bcs     $2b32c
02B2FC: 0C41 12D0      cmpi.w  #$12d0, D1
02B300: 622A           bhi     $2b32c
02B302: 0C42 0250      cmpi.w  #$250, D2
02B306: 6200 00CA      bhi     $2b3d2
02B30A: 002A 00A0 0001 ori.b   #$a0, ($1,A2)
02B310: 51EA 0082      sf      ($82,A2)
02B314: 4A6D 0090      tst.w   ($90,A5)
02B318: 6600 03D4      bne     $2b6ee
02B31C: 4AAD 0158      tst.l   ($158,A5)
02B320: 6700 03CC      beq     $2b6ee
02B324: 7002           moveq   #$2, D0
02B326: 4EF9 0000 5514 jmp     $5514.l
02B32C: 3F3C 0070      move.w  #$70, -(A7)
02B330: 4EB8 1886      jsr     $1886.w
02B334: 548F           addq.l  #2, A7
02B336: 066D 0010 0836 addi.w  #$10, ($836,A5)
02B33C: 206D 1B8A      movea.l ($1b8a,A5), A0
02B340: 08A8 0006 0001 bclr    #$6, ($1,A0)
02B346: 0212 0040      andi.b  #$40, (A2)
02B34A: 08EA 0002 0001 bset    #$2, ($1,A2)
02B350: 3B7C FFFF 1B88 move.w  #$ffff, ($1b88,A5)
02B356: 357C FFFF 003E move.w  #$ffff, ($3e,A2)
02B35C: 51EA 0082      sf      ($82,A2)
02B360: 122D E860      move.b  (-$17a0,A5), D1
02B364: E601           asr.b   #3, D1
02B366: D22A 0021      add.b   ($21,A2), D1
02B36A: 4401           neg.b   D1
02B36C: 0601 0080      addi.b  #-$80, D1
02B370: 1541 0021      move.b  D1, ($21,A2)
02B374: 322A 0022      move.w  ($22,A2), D1
02B378: E441           asr.w   #2, D1
02B37A: 936A 0022      sub.w   D1, ($22,A2)
02B37E: 322A 002C      move.w  ($2c,A2), D1
02B382: E441           asr.w   #2, D1
02B384: 936A 002C      sub.w   D1, ($2c,A2)
02B388: 3F3C 0089      move.w  #$89, -(A7)
02B38C: 4EB8 1886      jsr     $1886.w
02B390: 548F           addq.l  #2, A7
02B392: 4A40           tst.w   D0
02B394: 6B1E           bmi     $2b3b4
02B396: 357C 1C00 0006 move.w  #$1c00, ($6,A2)
02B39C: 0812 0006      btst    #$6, (A2)
02B3A0: 672E           beq     $2b3d0
02B3A2: 2F3C 0002 B90C move.l  #$2b90c, -(A7)
02B3A8: 3F3C 0007      move.w  #$7, -(A7)
02B3AC: 4EB8 0A8A      jsr     $a8a.w
02B3B0: 5C4F           addq.w  #6, A7
02B3B2: 4E75           rts
02B3B4: 357C E400 0006 move.w  #$e400, ($6,A2)
02B3BA: 0812 0006      btst    #$6, (A2)
02B3BE: 6610           bne     $2b3d0
02B3C0: 2F3C 0002 B90C move.l  #$2b90c, -(A7)
02B3C6: 3F3C 0007      move.w  #$7, -(A7)
02B3CA: 4EB8 0A8A      jsr     $a8a.w
02B3CE: 5C4F           addq.w  #6, A7
02B3D0: 4E75           rts
02B3D2: 3F3C 0070      move.w  #$70, -(A7)
02B3D6: 4EB8 1886      jsr     $1886.w
02B3DA: 548F           addq.l  #2, A7
02B3DC: 066D 0010 0836 addi.w  #$10, ($836,A5)
02B3E2: 206D 1B8A      movea.l ($1b8a,A5), A0
02B3E6: 08A8 0006 0001 bclr    #$6, ($1,A0)
02B3EC: 0212 0047      andi.b  #$47, (A2)
02B3F0: 08EA 0002 0001 bset    #$2, ($1,A2)
02B3F6: 3B7C FFFF 1B88 move.w  #$ffff, ($1b88,A5)
02B3FC: 357C FFFF 003E move.w  #$ffff, ($3e,A2)
02B402: 51EA 0082      sf      ($82,A2)
02B406: 122D E860      move.b  (-$17a0,A5), D1
02B40A: E601           asr.b   #3, D1
02B40C: D22A 0021      add.b   ($21,A2), D1
02B410: 4401           neg.b   D1
02B412: 0601 0080      addi.b  #-$80, D1
02B416: 1541 0021      move.b  D1, ($21,A2)
02B41A: 322A 0022      move.w  ($22,A2), D1
02B41E: E441           asr.w   #2, D1
02B420: 936A 0022      sub.w   D1, ($22,A2)
02B424: 322A 002C      move.w  ($2c,A2), D1
02B428: E441           asr.w   #2, D1
02B42A: 936A 002C      sub.w   D1, ($2c,A2)
02B42E: 3F3C 0089      move.w  #$89, -(A7)
02B432: 4EB8 1886      jsr     $1886.w
02B436: 548F           addq.l  #2, A7
02B438: 4A40           tst.w   D0
02B43A: 6B08           bmi     $2b444
02B43C: 357C 1C00 0006 move.w  #$1c00, ($6,A2)
02B442: 4E75           rts
02B444: 357C E400 0006 move.w  #$e400, ($6,A2)
02B44A: 4E75           rts
02B44C: 08EA 0005 0001 bset    #$5, ($1,A2)
02B452: 4A6D 0090      tst.w   ($90,A5)
02B456: 6600 0296      bne     $2b6ee
02B45A: 4AAD 0158      tst.l   ($158,A5)
02B45E: 6700 028E      beq     $2b6ee
02B462: 0812 0004      btst    #$4, (A2)
02B466: 6728           beq     $2b490
02B468: 0C41 0700      cmpi.w  #$700, D1
02B46C: 6522           bcs     $2b490
02B46E: 0C41 1900      cmpi.w  #$1900, D1
02B472: 621C           bhi     $2b490
02B474: 4A40           tst.w   D0
02B476: 6B08           bmi     $2b480
02B478: 0812 0006      btst    #$6, (A2)
02B47C: 6608           bne     $2b486
02B47E: 6010           bra     $2b490
02B480: 0812 0006      btst    #$6, (A2)
02B484: 660A           bne     $2b490
02B486: 3F3C 0088      move.w  #$88, -(A7)
02B48A: 4EB8 1886      jsr     $1886.w
02B48E: 548F           addq.l  #2, A7
02B490: 7004           moveq   #$4, D0
02B492: 6000 029C      bra     $2b730
02B496: 08EA 0005 0001 bset    #$5, ($1,A2)
02B49C: 4A03           tst.b   D3
02B49E: 6A00 0194      bpl     $2b634
02B4A2: 08EA 0007 0001 bset    #$7, ($1,A2)
02B4A8: 7800           moveq   #$0, D4
02B4AA: 3802           move.w  D2, D4
02B4AC: 88FC 0028      divu.w  #$28, D4
02B4B0: 0C44 000F      cmpi.w  #$f, D4
02B4B4: 6302           bls     $2b4b8
02B4B6: 780F           moveq   #$f, D4
02B4B8: 383B 4320 0432 move.w  ($432,PC,D4.w*2), D4
02B4BE: B044           cmp.w   D4, D0
02B4C0: 6C0A           bge     $2b4cc
02B4C2: 4444           neg.w   D4
02B4C4: B044           cmp.w   D4, D0
02B4C6: 6E00 00A0      bgt     $2b568
02B4CA: 4444           neg.w   D4
02B4CC: 0812 0001      btst    #$1, (A2)
02B4D0: 6600 010A      bne     $2b5dc
02B4D4: 0803 0001      btst    #$1, D3
02B4D8: 661C           bne     $2b4f6
02B4DA: 0C6A 0028 0022 cmpi.w  #$28, ($22,A2)
02B4E0: 6514           bcs     $2b4f6
02B4E2: 3F3C 0075      move.w  #$75, -(A7)
02B4E6: 4EB8 1886      jsr     $1886.w
02B4EA: 548F           addq.l  #2, A7
02B4EC: 3F3C 0056      move.w  #$56, -(A7)
02B4F0: 4EB8 1886      jsr     $1886.w
02B4F4: 548F           addq.l  #2, A7
02B4F6: 08EA 0001 0001 bset    #$1, ($1,A2)
02B4FC: 0644 00D8      addi.w  #$d8, D4
02B500: B044           cmp.w   D4, D0
02B502: 6D04           blt     $2b508
02B504: 3004           move.w  D4, D0
02B506: 6030           bra     $2b538
02B508: 4444           neg.w   D4
02B50A: B044           cmp.w   D4, D0
02B50C: 6E04           bgt     $2b512
02B50E: 3004           move.w  D4, D0
02B510: 6026           bra     $2b538
02B512: 0803 0001      btst    #$1, D3
02B516: 6708           beq     $2b520
02B518: 0C6A 000A 0022 cmpi.w  #$a, ($22,A2)
02B51E: 633E           bls     $2b55e
02B520: 302A 0022      move.w  ($22,A2), D0
02B524: E448           lsr.w   #2, D0
02B526: 916A 0022      sub.w   D0, ($22,A2)
02B52A: E448           lsr.w   #2, D0
02B52C: 916A 0022      sub.w   D0, ($22,A2)
02B530: 0C6A 0012 0022 cmpi.w  #$12, ($22,A2)
02B536: 622C           bhi     $2b564
02B538: 442A 0021      neg.b   ($21,A2)
02B53C: 062A 0080 0021 addi.b  #-$80, ($21,A2)
02B542: 42AA 002C      clr.l   ($2c,A2)
02B546: 0212 0040      andi.b  #$40, (A2)
02B54A: 426D 06C8      clr.w   ($6c8,A5)
02B54E: 0C6A 000A 0022 cmpi.w  #$a, ($22,A2)
02B554: 6308           bls     $2b55e
02B556: 357C 000A 0022 move.w  #$a, ($22,A2)
02B55C: 6006           bra     $2b564
02B55E: 357C 0009 0022 move.w  #$9, ($22,A2)
02B564: 4EBA 01EC      jsr     ($1ec,PC) ; ($2b752)
02B568: 0C41 0D00      cmpi.w  #$d00, D1
02B56C: 6220           bhi     $2b58e
02B56E: 357C 0D01 0008 move.w  #$d01, ($8,A2)
02B574: 442A 0021      neg.b   ($21,A2)
02B578: 322A 0022      move.w  ($22,A2), D1
02B57C: E449           lsr.w   #2, D1
02B57E: 3541 0022      move.w  D1, ($22,A2)
02B582: 3F3C 0075      move.w  #$75, -(A7)
02B586: 4EB8 1886      jsr     $1886.w
02B58A: 548F           addq.l  #2, A7
02B58C: 6024           bra     $2b5b2
02B58E: 0C41 1300      cmpi.w  #$1300, D1
02B592: 651E           bcs     $2b5b2
02B594: 357C 12FF 0008 move.w  #$12ff, ($8,A2)
02B59A: 442A 0021      neg.b   ($21,A2)
02B59E: 322A 0022      move.w  ($22,A2), D1
02B5A2: E449           lsr.w   #2, D1
02B5A4: 3541 0022      move.w  D1, ($22,A2)
02B5A8: 3F3C 0075      move.w  #$75, -(A7)
02B5AC: 4EB8 1886      jsr     $1886.w
02B5B0: 548F           addq.l  #2, A7
02B5B2: 0C42 0280      cmpi.w  #$280, D2
02B5B6: 651C           bcs     $2b5d4
02B5B8: 357C 0280 000A move.w  #$280, ($a,A2)
02B5BE: 322A 0022      move.w  ($22,A2), D1
02B5C2: E449           lsr.w   #2, D1
02B5C4: 3541 0022      move.w  D1, ($22,A2)
02B5C8: 302A 002C      move.w  ($2c,A2), D0
02B5CC: 4440           neg.w   D0
02B5CE: E240           asr.w   #1, D0
02B5D0: 3540 002C      move.w  D0, ($2c,A2)
02B5D4: 002A 00A0 0001 ori.b   #$a0, ($1,A2)
02B5DA: 4E75           rts
02B5DC: 0803 0001      btst    #$1, D3
02B5E0: 6614           bne     $2b5f6
02B5E2: 3F3C 0044      move.w  #$44, -(A7)
02B5E6: 4EB8 1886      jsr     $1886.w
02B5EA: 548F           addq.l  #2, A7
02B5EC: 302A 0022      move.w  ($22,A2), D0
02B5F0: E240           asr.w   #1, D0
02B5F2: 916A 0022      sub.w   D0, ($22,A2)
02B5F6: 08EA 0001 0001 bset    #$1, ($1,A2)
02B5FC: 0C40 2200      cmpi.w  #$2200, D0
02B600: 6D08           blt     $2b60a
02B602: 357C 2200 0006 move.w  #$2200, ($6,A2)
02B608: 600C           bra     $2b616
02B60A: 0C40 DE00      cmpi.w  #-$2200, D0
02B60E: 6E1E           bgt     $2b62e
02B610: 357C DE00 0006 move.w  #$de00, ($6,A2)
02B616: 426A 0022      clr.w   ($22,A2)
02B61A: 0252 4020      andi.w  #$4020, (A2)
02B61E: 426D 06C8      clr.w   ($6c8,A5)
02B622: 3F3C 0050      move.w  #$50, -(A7)
02B626: 4EB8 1886      jsr     $1886.w
02B62A: 548F           addq.l  #2, A7
02B62C: 4E75           rts
02B62E: 4EBA 01D6      jsr     ($1d6,PC) ; ($2b806)
02B632: 4E75           rts
02B634: 0640 1CE8      addi.w  #$1ce8, D0
02B638: 0C40 39D0      cmpi.w  #$39d0, D0
02B63C: 625C           bhi     $2b69a
02B63E: 0C41 0D00      cmpi.w  #$d00, D1
02B642: 6556           bcs     $2b69a
02B644: 0C41 1300      cmpi.w  #$1300, D1
02B648: 6250           bhi     $2b69a
02B64A: 0C42 0280      cmpi.w  #$280, D2
02B64E: 624A           bhi     $2b69a
02B650: 0C41 0D40      cmpi.w  #$d40, D1
02B654: 6216           bhi     $2b66c
02B656: 357C 0CFF 0008 move.w  #$cff, ($8,A2)
02B65C: 442A 0021      neg.b   ($21,A2)
02B660: 322A 0022      move.w  ($22,A2), D1
02B664: E449           lsr.w   #2, D1
02B666: 3541 0022      move.w  D1, ($22,A2)
02B66A: 602E           bra     $2b69a
02B66C: 0C41 12C0      cmpi.w  #$12c0, D1
02B670: 6516           bcs     $2b688
02B672: 357C 1301 0008 move.w  #$1301, ($8,A2)
02B678: 442A 0021      neg.b   ($21,A2)
02B67C: 322A 0022      move.w  ($22,A2), D1
02B680: E449           lsr.w   #2, D1
02B682: 3541 0022      move.w  D1, ($22,A2)
02B686: 6012           bra     $2b69a
02B688: 357C 0281 000A move.w  #$281, ($a,A2)
02B68E: 302A 002C      move.w  ($2c,A2), D0
02B692: 4440           neg.w   D0
02B694: E240           asr.w   #1, D0
02B696: 3540 002C      move.w  D0, ($2c,A2)
02B69A: 08EA 0005 0001 bset    #$5, ($1,A2)
02B6A0: 4E75           rts
02B6A2: 0441 0280      subi.w  #$280, D1
02B6A6: 0C41 1B00      cmpi.w  #$1b00, D1
02B6AA: 6342           bls     $2b6ee
02B6AC: 08EA 0006 0001 bset    #$6, ($1,A2)
02B6B2: 0641 0280      addi.w  #$280, D1
02B6B6: 0C41 0000      cmpi.w  #$0, D1
02B6BA: 6E08           bgt     $2b6c4
02B6BC: 357C 0000 0008 move.w  #$0, ($8,A2)
02B6C2: 600C           bra     $2b6d0
02B6C4: 0C41 2000      cmpi.w  #$2000, D1
02B6C8: 6D14           blt     $2b6de
02B6CA: 357C 2000 0008 move.w  #$2000, ($8,A2)
02B6D0: 302A 0022      move.w  ($22,A2), D0
02B6D4: E448           lsr.w   #2, D0
02B6D6: 3540 0022      move.w  D0, ($22,A2)
02B6DA: 442A 0021      neg.b   ($21,A2)
02B6DE: 4A6D 0090      tst.w   ($90,A5)
02B6E2: 660A           bne     $2b6ee
02B6E4: 4AAD 0158      tst.l   ($158,A5)
02B6E8: 6704           beq     $2b6ee
02B6EA: 7004           moveq   #$4, D0
02B6EC: 6042           bra     $2b730
02B6EE: 4CAA 0003 0006 movem.w ($6,A2), D0-D1
02B6F4: 0640 1800      addi.w  #$1800, D0
02B6F8: 0C40 3000      cmpi.w  #$3000, D0
02B6FC: 6310           bls     $2b70e
02B6FE: 0441 0B80      subi.w  #$b80, D1
02B702: 0C41 0900      cmpi.w  #$900, D1
02B706: 6206           bhi     $2b70e
02B708: 08EA 0003 0001 bset    #$3, ($1,A2)
02B70E: 4CAA 0003 0006 movem.w ($6,A2), D0-D1
02B714: 0640 1400      addi.w  #$1400, D0
02B718: 0C40 2800      cmpi.w  #$2800, D0
02B71C: 6310           bls     $2b72e
02B71E: 0441 0700      subi.w  #$700, D1
02B722: 0C41 1200      cmpi.w  #$1200, D1
02B726: 6206           bhi     $2b72e
02B728: 08EA 0004 0001 bset    #$4, ($1,A2)
02B72E: 4E75           rts
02B730: 206D 1B8E      movea.l ($1b8e,A5), A0
02B734: 2B48 1B8A      move.l  A0, ($1b8a,A5)
02B738: 0810 0000      btst    #$0, (A0)
02B73C: 660A           bne     $2b748
02B73E: 0892 0006      bclr    #$6, (A2)
02B742: 4EF9 0000 5514 jmp     $5514.l
02B748: 08D2 0006      bset    #$6, (A2)
02B74C: 4EF9 0000 5514 jmp     $5514.l

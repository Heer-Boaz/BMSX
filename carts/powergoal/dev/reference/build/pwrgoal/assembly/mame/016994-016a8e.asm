016994: 487A FF40      pea     (-$c0,PC) ; ($168d6)
016998: 4EB8 0B7E      jsr     $b7e.w
01699C: 584F           addq.w  #4, A7
01699E: 0892 0007      bclr    #$7, (A2)
0169A2: 08AA 0001 003D bclr    #$1, ($3d,A2)
0169A8: 426A 0088      clr.w   ($88,A2)
0169AC: 426A 0004      clr.w   ($4,A2)
0169B0: 3B6A 005E 3B68 move.w  ($5e,A2), ($3b68,A5)
0169B6: 3B7C FFFC 3B74 move.w  #$fffc, ($3b74,A5)
0169BC: 3B7C 0002 3B6A move.w  #$2, ($3b6a,A5)
0169C2: 3B6A 0006 3B4E move.w  ($6,A2), ($3b4e,A5)
0169C8: 3B6A 0008 3B50 move.w  ($8,A2), ($3b50,A5)
0169CE: 302A 005E      move.w  ($5e,A2), D0
0169D2: 0600 0010      addi.b  #$10, D0
0169D6: EA48           lsr.w   #5, D0
0169D8: 0240 000F      andi.w  #$f, D0
0169DC: 323B 0496      move.w  (-$6a,PC,D0.w*4), D1
0169E0: D36D 3B4E      add.w   D1, ($3b4e,A5)
0169E4: 323B 0490      move.w  (-$70,PC,D0.w*4), D1
0169E8: D36D 3B50      add.w   D1, ($3b50,A5)
0169EC: 082A 0004 0029 btst    #$4, ($29,A2)
0169F2: 6708           beq     $169fc
0169F4: 082A 0005 0029 btst    #$5, ($29,A2)
0169FA: 6610           bne     $16a0c
0169FC: 102A 0029      move.b  ($29,A2), D0
016A00: 0200 000F      andi.b  #$f, D0
016A04: 0C00 000F      cmpi.b  #$f, D0
016A08: 6600 E19E      bne     $14ba8
016A0C: 08ED 0003 3B48 bset    #$3, ($3b48,A5)
016A12: 3F3C 006B      move.w  #$6b, -(A7)
016A16: 4EB8 1886      jsr     $1886.w
016A1A: 548F           addq.l  #2, A7
016A1C: 0C6D 00C0 3B52 cmpi.w  #$c0, ($3b52,A5)
016A22: 6D0E           blt     $16a32
016A24: 49F9 0001 6A8E lea     $16a8e.l, A4
016A2A: 43F9 0001 6A96 lea     $16a96.l, A1
016A30: 6008           bra     $16a3a
016A32: 49FA 0068      lea     ($68,PC) ; ($16a9c), A4
016A36: 43FA 006C      lea     ($6c,PC) ; ($16aa4), A1
016A3A: 47FA FF30      lea     (-$d0,PC) ; ($1696c), A3
016A3E: 3C1C           move.w  (A4)+, D6
016A40: 7A00           moveq   #$0, D5
016A42: 3E11           move.w  (A1), D7
016A44: 4A47           tst.w   D7
016A46: 6706           beq     $16a4e
016A48: 5347           subq.w  #1, D7
016A4A: 5045           addq.w  #8, D5
016A4C: 60F6           bra     $16a44
016A4E: 4CAA 000C 0006 movem.w ($6,A2), D2-D3
016A54: 48E7 0040      movem.l A1, -(A7)
016A58: 6100 090E      bsr     $17368
016A5C: 4CDF 0200      movem.l (A7)+, A1
016A60: 4A6D 3B52      tst.w   ($3b52,A5)
016A64: 6706           beq     $16a6c
016A66: 4EB9 0002 ADCC jsr     $2adcc.l
016A6C: 3F3C 0001      move.w  #$1, -(A7)
016A70: 4EB8 0974      jsr     $974.w
016A74: 544F           addq.w  #2, A7
016A76: 51CE FFC8      dbra    D6, $16a40
016A7A: 5489           addq.l  #2, A1
016A7C: 3C1C           move.w  (A4)+, D6
016A7E: 6AC0           bpl     $16a40
016A80: 426A 0088      clr.w   ($88,A2)
016A84: 08AD 0003 3B48 bclr    #$3, ($3b48,A5)
016A8A: 4EFA E11C      jmp     (-$1ee4,PC) ; ($14ba8)

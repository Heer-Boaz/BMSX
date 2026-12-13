02F758: 3032 0161 0066 move.w  ([$66,A2]), D0
02F75E: 3200           move.w  D0, D1
02F760: E548           lsl.w   #2, D0
02F762: D041           add.w   D1, D0
02F764: D040           add.w   D0, D0
02F766: D06A 0024      add.w   ($24,A2), D0
02F76A: 103B 0120 0070 move.b  ($70,PC,D0.w), D0
02F770: 0240 00FF      andi.w  #$ff, D0
02F774: 3540 00B8      move.w  D0, ($b8,A2)
02F778: 4EBA 0210      jsr     ($210,PC) ; ($2f98a)
02F77C: 4E71           nop
02F77E: 266A 0066      movea.l ($66,A2), A3
02F782: 4A6D 0090      tst.w   ($90,A5)
02F786: 6600 0032      bne     $2f7ba
02F78A: 4A2A 0001      tst.b   ($1,A2)
02F78E: 6BFF FFFE 5418 bmi     $14ba8; (2+)
02F794: 4EBA 0404      jsr     ($404,PC) ; ($2fb9a)
02F798: 4E71           nop
02F79A: 66DC           bne     $2f778
02F79C: 4EB9 0003 3002 jsr     $33002.l
02F7A2: 4A2B 0018      tst.b   ($18,A3)
02F7A6: 6600 000A      bne     $2f7b2
02F7AA: 4EB9 0003 0C48 jsr     $30c48.l
02F7B0: 60CC           bra     $2f77e
02F7B2: 4EB9 0003 127E jsr     $3127e.l
02F7B8: 60C4           bra     $2f77e
02F7BA: 0C6D 0002 0090 cmpi.w  #$2, ($90,A5)
02F7C0: 620A           bhi     $2f7cc
02F7C2: 4EBA 0346      jsr     ($346,PC) ; ($2fb0a)
02F7C6: 4E71           nop
02F7C8: 6000 FFB4      bra     $2f77e
02F7CC: 4EB9 0003 3002 jsr     $33002.l
02F7D2: 4EB9 0003 3236 jsr     $33236.l
02F7D8: 6000 FFA4      bra     $2f77e

023406: 302D 3B6C      move.w  ($3b6c,A5), D0
02340A: 4A6D 3B4E      tst.w   ($3b4e,A5)
02340E: 6A02           bpl     $23412
023410: 4440           neg.w   D0
023412: 4A40           tst.w   D0
023414: 6A02           bpl     $23418
023416: 4E75           rts
023418: 4A6D 3B6C      tst.w   ($3b6c,A5)
02341C: 6606           bne     $23424
02341E: 7400           moveq   #$0, D2
023420: 5342           subq.w  #1, D2
023422: 4E75           rts
023424: 4CAD 0003 3B4E movem.w ($3b4e,A5), D0-D1
02342A: 3400           move.w  D0, D2
02342C: D46D 3B6C      add.w   ($3b6c,A5), D2
023430: 6A02           bpl     $23434
023432: 4442           neg.w   D2
023434: 0C42 1C00      cmpi.w  #$1c00, D2
023438: 620A           bhi     $23444
02343A: D06D 3B6C      add.w   ($3b6c,A5), D0
02343E: D26D 3B70      add.w   ($3b70,A5), D1
023442: 60E6           bra     $2342a
023444: 7400           moveq   #$0, D2
023446: 4E75           rts
023448: 3401           move.w  D1, D2
02344A: 3542 0004      move.w  D2, ($4,A2)
02344E: 4EB8 201A      jsr     $201a.w
023452: 48C0           ext.l   D0
023454: 0680 0000 0001 addi.l  #$1, D0
02345A: E280           asr.l   #1, D0
02345C: C1C2           muls.w  D2, D0
02345E: D080           add.l   D0, D0
023460: D080           add.l   D0, D0
023462: 4840           swap    D0
023464: 48C1           ext.l   D1
023466: 0681 0000 0001 addi.l  #$1, D1
02346C: E281           asr.l   #1, D1
02346E: C3C2           muls.w  D2, D1
023470: D281           add.l   D1, D1
023472: D281           add.l   D1, D1
023474: 4841           swap    D1
023476: D16A 0006      add.w   D0, ($6,A2)
02347A: D36A 0008      add.w   D1, ($8,A2)
02347E: 4E75           rts

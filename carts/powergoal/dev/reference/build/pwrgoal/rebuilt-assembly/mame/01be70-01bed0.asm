01BE70: 4CAA 001C 0006 movem.w ($6,A2), D2-D4
01BE76: 4EB8 45FA      jsr     $45fa.w
01BE7A: 4EB8 4730      jsr     $4730.w
01BE7E: 2540 0054      move.l  D0, ($54,A2)
01BE82: 48AA 001C 004C movem.w D2-D4, ($4c,A2)
01BE88: 3548 0052      move.w  A0, ($52,A2)
01BE8C: 082D 0006 F7B5 btst    #$6, (-$84b,A5)
01BE92: 6606           bne     $1be9a
01BE94: 356A 005E 005C move.w  ($5e,A2), ($5c,A2)
01BE9A: 102A 00DE      move.b  ($de,A2), D0
01BE9E: 6710           beq     $1beb0
01BEA0: 4880           ext.w   D0
01BEA2: 422A 00DE      clr.b   ($de,A2)
01BEA6: 3540 00E2      move.w  D0, ($e2,A2)
01BEAA: 3540 00E4      move.w  D0, ($e4,A2)
01BEAE: 601A           bra     $1beca
01BEB0: 302A 00E2      move.w  ($e2,A2), D0
01BEB4: B06A 00E4      cmp.w   ($e4,A2), D0
01BEB8: 6710           beq     $1beca
01BEBA: 3540 00E4      move.w  D0, ($e4,A2)
01BEBE: 41FA 0030      lea     ($30,PC) ; ($1bef0), A0
01BEC2: E540           asl.w   #2, D0
01BEC4: 2570 0000 00DE move.l  (A0,D0.w), ($de,A2)
01BECA: 206A 00DE      movea.l ($de,A2), A0
01BECE: 4E90           jsr     (A0)

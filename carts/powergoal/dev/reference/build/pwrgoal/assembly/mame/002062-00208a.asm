002062: 2F02           move.l  D2, -(A7)
002064: 0240 00FF      andi.w  #$ff, D0
002068: 3400           move.w  D0, D2
00206A: 0602 00C0      addi.b  #-$40, D2
00206E: 343B 2320 021A move.w  ($21a,PC,D2.w*2), D2
002074: 303B 0320 0214 move.w  ($214,PC,D0.w*2), D0
00207A: C1C1           muls.w  D1, D0
00207C: E580           asl.l   #2, D0
00207E: 4840           swap    D0
002080: C3C2           muls.w  D2, D1
002082: E581           asl.l   #2, D1
002084: 4841           swap    D1
002086: 241F           move.l  (A7)+, D2
002088: 4E75           rts

00200A: 0600 00C0      addi.b  #-$40, D0
00200E: 0240 00FF      andi.w  #$ff, D0
002012: 303B 0320 0076 move.w  ($76,PC,D0.w*2), D0
002018: 4E75           rts
00201A: 0240 00FF      andi.w  #$ff, D0
00201E: 3200           move.w  D0, D1
002020: 0601 00C0      addi.b  #-$40, D1
002024: 323B 1320 0064 move.w  ($64,PC,D1.w*2), D1
00202A: 303B 0320 005E move.w  ($5e,PC,D0.w*2), D0
002030: 4E75           rts

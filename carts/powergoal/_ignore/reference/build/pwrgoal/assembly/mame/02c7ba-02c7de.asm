02C7BA: 41ED 39C8 lea     ($39c8,A5), A0
02C7BE: 0812 0000 btst    #$0, (A2)
02C7C2: 6604      bne     $2c7c8
02C7C4: 41ED 3A48 lea     ($3a48,A5), A0
02C7C8: 302D 1B9C move.w  ($1b9c,A5), D0
02C7CC: E248      lsr.w   #1, D0
02C7CE: D068 001A add.w   ($1a,A0), D0
02C7D2: 4440      neg.w   D0
02C7D4: 0640 002A addi.w  #$2a, D0
02C7D8: 1140 006C move.b  D0, ($6c,A0)
02C7DC: 4E75      rts

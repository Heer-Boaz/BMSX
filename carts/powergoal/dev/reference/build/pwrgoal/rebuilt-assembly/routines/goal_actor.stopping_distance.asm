; Original mixed WORD/BYTE stopping-distance arithmetic
; C: logic/recovered_goal_actor.c :: stopping_distance
; Contract: factored-helper; source SHA256: 5bb8f7ee5664b5c7185e0c49f53ea9ba330cbc5a8b5d93e4680e4839bdf529f2
; Program SHA256: 3e8f8cfb966374c0941b50931986ef3ab346eab99a86c07e055c1386a4e9ed2d
; Entries: 0x007c80, 0x010b18
; ADDQ.W speed+1, then ADDQ.B on the same D2 word, LSR.W half, ADDX.W odd correction, MULU.W and final ADD.W. The low-byte wrap is intentionally preserved. Shared fieldplayer/official formula.
; Validation: build/pwrgoal/goal-actor/validation.json [historical attestation only; original execution not repeated]
;

; Code interval begins at 0x007c80
007C80: 7400                     moveq   #$0, D2
007C82: 342A0030                 move.w  ($30,A2), D2
007C86: 5242                     addq.w  #1, D2
007C88: 3602                     move.w  D2, D3
007C8A: 5202                     addq.b  #1, D2
007C8C: 7000                     moveq   #$0, D0
007C8E: E24B                     lsr.w   #1, D3
007C90: 6402                     bcc     $7c94
007C92: D143                     addx.w  D3, D0
007C94: C4C3                     mulu.w  D3, D2
007C96: D440                     add.w   D0, D2

; Code interval begins at 0x010b18
010B18: 7400                     moveq   #$0, D2
010B1A: 342A0088                 move.w  ($88,A2), D2
010B1E: 5242                     addq.w  #1, D2
010B20: 3602                     move.w  D2, D3
010B22: 5202                     addq.b  #1, D2
010B24: 7000                     moveq   #$0, D0
010B26: E24B                     lsr.w   #1, D3
010B28: 6402                     bcc     $10b2c
010B2A: D143                     addx.w  D3, D0
010B2C: C4C3                     mulu.w  D3, D2
010B2E: D440                     add.w   D0, D2

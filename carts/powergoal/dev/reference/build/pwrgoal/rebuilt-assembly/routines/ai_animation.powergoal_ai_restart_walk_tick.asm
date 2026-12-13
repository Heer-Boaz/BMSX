; powergoal_ai_restart_walk_tick
; C: logic/recovered_ai_animation.c :: powergoal_ai_restart_walk_tick
; Contract: partial; source SHA256: a1554152a410b26ce19c1346db51c90b2e4ab84536d5c8012fd18c1098560ef3
; Program SHA256: 3e8f8cfb966374c0941b50931986ef3ab346eab99a86c07e055c1386a4e9ed2d
; Entries: 0x010d24, 0x010d52, 0x010d7c
; LOD0..2;10d24/10d7c add3 for actor.byte1 bit5,10d52 does not. Phase=WORD(old_phase+(speed>>3)); unsigned>=80 resets0. ANDI.Bf8 preserves the high byte. OriginalD6 exits as masked writtenphase>>2 with highword0, even when clipped; this live register affects the next action10 interval. No ordinary footstep logic is inserted.
; Validation: build/pwrgoal/ai-animations/original-instruction-validation.json [historical attestation only; original execution not repeated]
;

; Code interval begins at 0x010d24
010D24: 7C50                     moveq   #$50, D6
010D26: 4EB84580                 jsr     $4580.w
010D2A: 48AA000C004C             movem.w D2-D3, ($4c,A2)
010D30: 25400054                 move.l  D0, ($54,A2)
010D34: 4EB84730                 jsr     $4730.w
010D38: 322DFC48                 move.w  (-$3b8,A5), D1
010D3C: 082A00050001             btst    #$5, ($1,A2)
010D42: 6702                     beq     $10d46
010D44: 5641                     addq.w  #3, D1
010D46: 323B12D0                 move.w  (-$30,PC,D1.w*2), D1
010D4A: 6056                     bra     $10da2

; Code interval begins at 0x010d52
010D52: 7C50                     moveq   #$50, D6
010D54: 4EB84580                 jsr     $4580.w
010D58: 48AA000C004C             movem.w D2-D3, ($4c,A2)
010D5E: 25400054                 move.l  D0, ($54,A2)
010D62: 4EB84730                 jsr     $4730.w
010D66: 322DFC48                 move.w  (-$3b8,A5), D1
010D6A: 323B12E0                 move.w  (-$20,PC,D1.w*2), D1
010D6E: 6032                     bra     $10da2

; Code interval begins at 0x010d7c
010D7C: 7C50                     moveq   #$50, D6
010D7E: 4EB84580                 jsr     $4580.w
010D82: 48AA000C004C             movem.w D2-D3, ($4c,A2)
010D88: 25400054                 move.l  D0, ($54,A2)
010D8C: 4EB84730                 jsr     $4730.w
010D90: 322DFC48                 move.w  (-$3b8,A5), D1
010D94: 082A00050001             btst    #$5, ($1,A2)
010D9A: 6702                     beq     $10d9e
010D9C: 5641                     addq.w  #3, D1
010D9E: 323B12D0                 move.w  (-$30,PC,D1.w*2), D1
010DA2: 302A0088                 move.w  ($88,A2), D0
010DA6: E648                     lsr.w   #3, D0
010DA8: D06A0058                 add.w   ($58,A2), D0
010DAC: B046                     cmp.w   D6, D0
010DAE: 6502                     bcs     $10db2
010DB0: 4240                     clr.w   D0
010DB2: 35400058                 move.w  D0, ($58,A2)
010DB6: 020000F8                 andi.b  #$f8, D0
010DBA: 3C00                     move.w  D0, D6
010DBC: E44E                     lsr.w   #2, D6
010DBE: D041                     add.w   D1, D0
010DC0: 356A00880004             move.w  ($88,A2), ($4,A2)
010DC6: 600E                     bra     $10dd6

; Code interval begins at 0x010dd6
010DD6: 6116                     bsr     $10dee
010DD8: 7210                     moveq   #$10, D1
010DDA: D22A005F                 add.b   ($5f,A2), D1
010DDE: EA49                     lsr.w   #5, D1
010DE0: D240                     add.w   D0, D1
010DE2: 302A0020                 move.w  ($20,A2), D0
010DE6: 4840                     swap    D0
010DE8: 3001                     move.w  D1, D0
010DEA: 4EF831A0                 jmp     $31a0.w
010DEE: 3202                     move.w  D2, D1
010DF0: 064100E0                 addi.w  #$e0, D1
010DF4: 0C4101C0                 cmpi.w  #$1c0, D1
010DF8: 640C                     bcc     $10e06
010DFA: 3203                     move.w  D3, D1
010DFC: 06410070                 addi.w  #$70, D1
010E00: 0C410170                 cmpi.w  #$170, D1
010E04: 6502                     bcs     $10e08
010E06: 584F                     addq.w  #4, A7
010E08: 4E75                     rts

; ROM DATA 0x010d18..0x010d24 exclusive: Six original LOD0/1/2 bases followed by actor.byte1 bit5 alternatives
; SHA256 9b08225ffc5e615fb7d7290ebeeba2477ae61c66dd9d100f5609077f7d7091f0
010D18: 0BFA0EB2152C1DAD1EA92124         dc.w $0BFA, $0EB2, $152C, $1DAD, $1EA9, $2124

; ROM DATA 0x010d4c..0x010d52 exclusive: Three goal-underlay LOD bases; actor.byte1 bit5 is ignored
; SHA256 758352c099ffecc7ba83fdd56dafa6703fab4346be51372fd5224a1bfb7c0b9d
010D4C: 0C4A0F02157C                     dc.w $0C4A, $0F02, $157C

; ROM DATA 0x010d70..0x010d7c exclusive: Six original LOD0/1/2 bases followed by actor.byte1 bit5 alternatives
; SHA256 749bef871c235c6aed6679937c400706f1d0fb6cbf14c9dd4273f103b3ea240b
010D70: 0ABE0DF213811DAD1EA92124         dc.w $0ABE, $0DF2, $1381, $1DAD, $1EA9, $2124

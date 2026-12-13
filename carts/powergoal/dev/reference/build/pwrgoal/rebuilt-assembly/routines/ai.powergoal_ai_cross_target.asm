; powergoal_ai_cross_target
; C: logic/recovered_ai.c :: powergoal_ai_cross_target
; Contract: reconstructed; source SHA256: ed61c1531d814c5ea8164fcd8156cb278dbbf128431a8151dd92a26fcd0d9f4b
; Program SHA256: 3e8f8cfb966374c0941b50931986ef3ab346eab99a86c07e055c1386a4e9ed2d
; Entries: 0x02ffcc
; 
; Validation: build/pwrgoal/ai/validation.json [historical attestation only; original execution not repeated]
;

; Code interval begins at 0x02ffcc
02FFCC: 303C1700                 move.w  #$1700, D0
02FFD0: 4A2B0017                 tst.b   ($17,A3)
02FFD4: 6602                     bne     $2ffd8
02FFD6: 4440                     neg.w   D0
02FFD8: 323C1000                 move.w  #$1000, D1
02FFDC: 906A0006                 sub.w   ($6,A2), D0
02FFE0: 926A0008                 sub.w   ($8,A2), D1
02FFE4: 4EB90002BC1C             jsr     $2bc1c.l
02FFEA: 142DE860                 move.b  (-$17a0,A5), D2
02FFEE: 4882                     ext.w   D2
02FFF0: D442                     add.w   D2, D2
02FFF2: 162DE861                 move.b  (-$179f,A5), D3
02FFF6: 4883                     ext.w   D3
02FFF8: E543                     asl.w   #2, D3
02FFFA: D443                     add.w   D3, D2
02FFFC: D242                     add.w   D2, D1
02FFFE: 357C002C008A             move.w  #$2c, ($8a,A2)
030004: 3541008C                 move.w  D1, ($8c,A2)
030008: 06000010                 addi.b  #$10, D0
03000C: 024000E0                 andi.w  #$e0, D0
030010: 4E75                     rts

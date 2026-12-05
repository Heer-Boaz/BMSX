; Andere actor tekenen met oorspronkelijke D4-hoogtecache
; C: logic/recovered_keeper_state6.c :: opponent_render
; Contract: factored-helper; source SHA256: 9d6a985c7e55633ed21a014835be3b0c46db1fabc4f0dbbd95b869a2d5d49fce
; Program SHA256: 3e8f8cfb966374c0941b50931986ef3ab346eab99a86c07e055c1386a4e9ed2d
; Entries: 0x021380
; MOVEM.W A3+6 sign-extends XYZ.45fa leaves D4.L as original height; MOVE.L D4,A3+54 writes that height, not returned D0 scale.4730 then derives draw word. ID146e+(full facingWORD>>5), full actor20 renderword, no helper clip. Original31a0 return213a8 identifies the victim world source; all six queue arguments and sourceXYZ are checked.
; Validation: build/pwrgoal/keeper-state6/validation.json [historical attestation only; original execution not repeated]
;

; Code interval begins at 0x021380
021380: 4CAB001C0006             movem.w ($6,A3), D2-D4
021386: 4EB845FA                 jsr     $45fa.w
02138A: 27440054                 move.l  D4, ($54,A3)
02138E: 4EB84730                 jsr     $4730.w
021392: 302B005E                 move.w  ($5e,A3), D0
021396: EA48                     lsr.w   #5, D0
021398: 0640146E                 addi.w  #$146e, D0
02139C: 4840                     swap    D0
02139E: 302B0020                 move.w  ($20,A3), D0
0213A2: 4840                     swap    D0
0213A4: 4EB831A0                 jsr     $31a0.w
0213A8: 4E75                     rts

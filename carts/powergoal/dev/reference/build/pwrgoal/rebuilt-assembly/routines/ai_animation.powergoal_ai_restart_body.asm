; powergoal_ai_restart_body
; C: logic/recovered_ai_animation.c :: powergoal_ai_restart_body
; Contract: leaf; source SHA256: a1554152a410b26ce19c1346db51c90b2e4ab84536d5c8012fd18c1098560ef3
; Program SHA256: 3e8f8cfb966374c0941b50931986ef3ab346eab99a86c07e055c1386a4e9ed2d
; Entries: 0x010dd6
; MOVEQ16 plus ADD.B actor+5f discards the original facing high byte, unlike179d0. A visible coordinate can request a display candidate; callers must preserve the separate real projection/visibility contract.
; Validation: build/pwrgoal/ai-animations/original-instruction-validation.json [historical attestation only; original execution not repeated]
;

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

; Ground4580 projection; no facing addition or shadow
; C: logic/recovered_near_action.c :: powergoal_near_action_images
; Contract: render-boundary; source SHA256: 4429698a9f04785ce64fb2b304fb19b409409a54e07643fe90d8ed020d71b4c6
; Program SHA256: 3e8f8cfb966374c0941b50931986ef3ab346eab99a86c07e055c1386a4e9ed2d
; Entries: 0x017188
; Ground4580 projection; no facing addition or shadow. NonzeroLOD and rawscale<20000 select word3. Cache effects checked against explicit renderer boundary inputs.
; Validation: build/pwrgoal/near-action/validation.json [historical attestation only; original execution not repeated]
;

; Code interval begins at 0x017188
017188: 4CAA000C0006             movem.w ($6,A2), D2-D3
01718E: 4EB84580                 jsr     $4580.w
017192: 3202                     move.w  D2, D1
017194: 064100E0                 addi.w  #$e0, D1
017198: 0C4101C0                 cmpi.w  #$1c0, D1
01719C: 6442                     bcc     $171e0
01719E: 3203                     move.w  D3, D1
0171A0: 06410080                 addi.w  #$80, D1
0171A4: 0C410180                 cmpi.w  #$180, D1
0171A8: 6436                     bcc     $171e0
0171AA: 25400054                 move.l  D0, ($54,A2)
0171AE: 322DFC48                 move.w  (-$3b8,A5), D1
0171B2: 670C                     beq     $171c0
0171B4: 0C8000020000             cmpi.l  #$20000, D0
0171BA: 6404                     bcc     $171c0
0171BC: D080                     add.l   D0, D0
0171BE: 7203                     moveq   #$3, D1
0171C0: 32331200                 move.w  (A3,D1.w*2), D1
0171C4: DA41                     add.w   D1, D5
0171C6: 4EB84730                 jsr     $4730.w
0171CA: 48AA001C004C             movem.w D2-D4, ($4c,A2)
0171D0: 35480052                 move.w  A0, ($52,A2)
0171D4: 302A0020                 move.w  ($20,A2), D0
0171D8: 4840                     swap    D0
0171DA: 3005                     move.w  D5, D0
0171DC: 4EF831A0                 jmp     $31a0.w
0171E0: 48AA001C004C             movem.w D2-D4, ($4c,A2)
0171E6: 4E75                     rts

; ROM DATA 0x01613a..0x016142 exclusive: Four image bases09d6,1271,1271,18ea
; SHA256 008413a521d6957691f3a40a6f64abe4bf450902e32e44dbd95d2f1fc8d44f10
01613A: 09D61271127118EA                 dc.w $09D6, $1271, $1271, $18EA

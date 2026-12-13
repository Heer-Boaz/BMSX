; next_controller
; C: logic/recovered_selection.c :: next_controller
; Contract: reconstructed; source SHA256: 9de0cae972e2fd60a7d7e327db1c43b9a6f93049471d62739d237eb50e51d294
; Program SHA256: 3e8f8cfb966374c0941b50931986ef3ab346eab99a86c07e055c1386a4e9ed2d
; Entries: 0x02c31e, 0x02c394, 0x02c40a
; C factoring of three original round-robin loops. The free-ball loop advances once before testing the mask; the owner/keeper loops test the incoming controller first.
; Validation: build/pwrgoal/selection/validation.json [historical attestation only; original execution not repeated]
;

; Code interval begins at 0x02c31e
02C31E: 302A0050                 move.w  ($50,A2), D0
02C322: 7203                     moveq   #$3, D1
02C324: 0107                     btst    D0, D7
02C326: 660A                     bne     $2c332
02C328: 5240                     addq.w  #1, D0
02C32A: 02400003                 andi.w  #$3, D0
02C32E: 51C9FFF4                 dbra    D1, $2c324

; Code interval begins at 0x02c394
02C394: 302A0050                 move.w  ($50,A2), D0
02C398: 7203                     moveq   #$3, D1
02C39A: 5240                     addq.w  #1, D0
02C39C: 02400003                 andi.w  #$3, D0
02C3A0: 0107                     btst    D0, D7
02C3A2: 6608                     bne     $2c3ac
02C3A4: 51C9FFF4                 dbra    D1, $2c39a
02C3A8: 6000015E                 bra     $2c508

; Code interval begins at 0x02c40a
02C40A: 302A0050                 move.w  ($50,A2), D0
02C40E: 7203                     moveq   #$3, D1
02C410: 0107                     btst    D0, D7
02C412: 660A                     bne     $2c41e
02C414: 5240                     addq.w  #1, D0
02C416: 02400003                 andi.w  #$3, D0
02C41A: 51C9FFF4                 dbra    D1, $2c410

; Baloverlay met richtingsvariant
; C: logic/recovered_keeper_animation.c :: powergoal_keeper_ball_overlay
; Contract: reconstructed; source SHA256: d6f1539c7d0a95d56523b9040e9098544d30599316299160af1b231cb388845b
; Program SHA256: 3e8f8cfb966374c0941b50931986ef3ab346eab99a86c07e055c1386a4e9ed2d
; Entries: 0x022a2e
; Aanroep31a0 wordt een render-event. Tekenen gebruikt de oude frame-index vóór het aftellen.
; Validation: build/pwrgoal/keeper-animations/original-instruction-validation.json [historical attestation only; original execution not repeated]
;

; Code interval begins at 0x022a2e
022A2E: 202A00F6                 move.l  ($f6,A2), D0
022A32: 028000FFFFFF             andi.l  #$ffffff, D0
022A38: 2040                     movea.l D0, A0
022A3A: 7000                     moveq   #$0, D0
022A3C: 302A0058                 move.w  ($58,A2), D0
022A40: 6A02                     bpl     $22a44
022A42: 7000                     moveq   #$0, D0
022A44: 30300200                 move.w  (A0,D0.w*2), D0
022A48: D06A00EC                 add.w   ($ec,A2), D0
022A4C: 4CAA001C004C             movem.w ($4c,A2), D2-D4
022A52: 306A0052                 movea.w ($52,A2), A0
022A56: 4EB831A0                 jsr     $31a0.w
022A5A: 4E75                     rts

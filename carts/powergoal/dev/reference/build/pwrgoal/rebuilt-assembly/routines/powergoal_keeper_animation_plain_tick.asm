; Keeperreeks met expliciete pose
; C: logic/recovered_keeper_animation.c :: powergoal_keeper_animation_plain_tick
; Contract: reconstructed; source SHA256: d6f1539c7d0a95d56523b9040e9098544d30599316299160af1b231cb388845b
; Program SHA256: 3e8f8cfb966374c0941b50931986ef3ab346eab99a86c07e055c1386a4e9ed2d
; Entries: 0x022996
; Aanroep31a0 wordt een render-event. Tekenen gebruikt de oude frame-index vóór het aftellen.
; Validation: build/pwrgoal/keeper-animations/original-instruction-validation.json [historical attestation only; original execution not repeated]
;

; Code interval begins at 0x022996
022996: 202A00E6                 move.l  ($e6,A2), D0
02299A: 028000FFFFFF             andi.l  #$ffffff, D0
0229A0: 2040                     movea.l D0, A0
0229A2: 302A0058                 move.w  ($58,A2), D0
0229A6: 6A02                     bpl     $229aa
0229A8: 7000                     moveq   #$0, D0
0229AA: 342A004C                 move.w  ($4c,A2), D2
0229AE: 362A004E                 move.w  ($4e,A2), D3
0229B2: 064200E0                 addi.w  #$e0, D2
0229B6: 0C4201C0                 cmpi.w  #$1c0, D2
0229BA: 6424                     bcc     $229e0
0229BC: 06430070                 addi.w  #$70, D3
0229C0: 0C430170                 cmpi.w  #$170, D3
0229C4: 641A                     bcc     $229e0
0229C6: 30300402                 move.w  ($2,A0,D0.w*4), D0
0229CA: 4840                     swap    D0
0229CC: 302A0020                 move.w  ($20,A2), D0
0229D0: 4840                     swap    D0
0229D2: 4CAA001C004C             movem.w ($4c,A2), D2-D4
0229D8: 306A0052                 movea.w ($52,A2), A0
0229DC: 4EB831A0                 jsr     $31a0.w
0229E0: 536A005A                 subq.w  #1, ($5a,A2)
0229E4: 6502                     bcs     $229e8
0229E6: 4E75                     rts
0229E8: 526A0058                 addq.w  #1, ($58,A2)
0229EC: 202A00E6                 move.l  ($e6,A2), D0
0229F0: 028000FFFFFF             andi.l  #$ffffff, D0
0229F6: 2040                     movea.l D0, A0
0229F8: 302A0058                 move.w  ($58,A2), D0
0229FC: 30300402                 move.w  ($2,A0,D0.w*4), D0
022A00: 6720                     beq     $22a22
022A02: 5240                     addq.w  #1, D0
022A04: 5340                     subq.w  #1, D0
022A06: 640E                     bcc     $22a16
022A08: 426A0058                 clr.w   ($58,A2)
022A0C: 30280002                 move.w  ($2,A0), D0
022A10: 3550005A                 move.w  (A0), ($5a,A2)
022A14: 4E75                     rts
022A16: 302A0058                 move.w  ($58,A2), D0
022A1A: 35700400005A             move.w  (A0,D0.w*4), ($5a,A2)
022A20: 4E75                     rts
022A22: 426A005A                 clr.w   ($5a,A2)
022A26: 357CFFFF0058             move.w  #$ffff, ($58,A2)
022A2C: 4E75                     rts

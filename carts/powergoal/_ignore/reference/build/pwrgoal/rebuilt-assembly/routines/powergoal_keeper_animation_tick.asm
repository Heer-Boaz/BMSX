; Keeperreeks met richtingsvariant
; C: logic/recovered_keeper_animation.c :: powergoal_keeper_animation_tick
; Contract: reconstructed; source SHA256: d6f1539c7d0a95d56523b9040e9098544d30599316299160af1b231cb388845b
; Program SHA256: 3e8f8cfb966374c0941b50931986ef3ab346eab99a86c07e055c1386a4e9ed2d
; Entries: 0x0228e2
; Aanroep31a0 wordt een render-event. Tekenen gebruikt de oude frame-index vóór het aftellen.
; Validation: build/pwrgoal/keeper-animations/original-instruction-validation.json [historical attestation only; original execution not repeated]
;

; Code interval begins at 0x0228e2
0228E2: 202A00E6                 move.l  ($e6,A2), D0
0228E6: 028000FFFFFF             andi.l  #$ffffff, D0
0228EC: 2040                     movea.l D0, A0
0228EE: 302A0058                 move.w  ($58,A2), D0
0228F2: 6A02                     bpl     $228f6
0228F4: 7000                     moveq   #$0, D0
0228F6: 342A004C                 move.w  ($4c,A2), D2
0228FA: 362A004E                 move.w  ($4e,A2), D3
0228FE: 064200E0                 addi.w  #$e0, D2
022902: 0C4201C0                 cmpi.w  #$1c0, D2
022906: 6440                     bcc     $22948
022908: 06430070                 addi.w  #$70, D3
02290C: 0C430170                 cmpi.w  #$170, D3
022910: 6436                     bcc     $22948
022912: 30300402                 move.w  ($2,A0,D0.w*4), D0
022916: D06A00EC                 add.w   ($ec,A2), D0
02291A: 4840                     swap    D0
02291C: 302A0020                 move.w  ($20,A2), D0
022920: 0C6A000A000A             cmpi.w  #$a, ($a,A2)
022926: 6D10                     blt     $22938
022928: 08120000                 btst    #$0, (A2)
02292C: 6706                     beq     $22934
02292E: 303C0032                 move.w  #$32, D0
022932: 6004                     bra     $22938
022934: 303C0031                 move.w  #$31, D0
022938: 4840                     swap    D0
02293A: 4CAA001C004C             movem.w ($4c,A2), D2-D4
022940: 306A0052                 movea.w ($52,A2), A0
022944: 4EB831A0                 jsr     $31a0.w
022948: 536A005A                 subq.w  #1, ($5a,A2)
02294C: 6502                     bcs     $22950
02294E: 4E75                     rts
022950: 526A0058                 addq.w  #1, ($58,A2)
022954: 202A00E6                 move.l  ($e6,A2), D0
022958: 028000FFFFFF             andi.l  #$ffffff, D0
02295E: 2040                     movea.l D0, A0
022960: 302A0058                 move.w  ($58,A2), D0
022964: 30300402                 move.w  ($2,A0,D0.w*4), D0
022968: 6720                     beq     $2298a
02296A: 5240                     addq.w  #1, D0
02296C: 5340                     subq.w  #1, D0
02296E: 640E                     bcc     $2297e
022970: 426A0058                 clr.w   ($58,A2)
022974: 30280002                 move.w  ($2,A0), D0
022978: 3550005A                 move.w  (A0), ($5a,A2)
02297C: 4E75                     rts
02297E: 302A0058                 move.w  ($58,A2), D0
022982: 35700400005A             move.w  (A0,D0.w*4), ($5a,A2)
022988: 4E75                     rts
02298A: 426A005A                 clr.w   ($5a,A2)
02298E: 357CFFFF0058             move.w  #$ffff, ($58,A2)
022994: 4E75                     rts

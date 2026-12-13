; Loopsnelheid naar animatiefase en bezitsgeluid
; C: logic/recovered_walk_animation.c :: powergoal_walk_animation_tick
; Contract: reconstructed; source SHA256: 8aed610365e18805b02c7817ed3801a896853e5fee936bfce7fc2153370f44a0
; Program SHA256: 3e8f8cfb966374c0941b50931986ef3ab346eab99a86c07e055c1386a4e9ed2d
; Entries: 0x017116
; Interval na projectie/zichtbaarheid en vóór sprite submission; D5 is graphic-base en D6 de faselimiet.
; Validation: build/pwrgoal/walk-animations/original-instruction-validation.json [historical attestation only; original execution not repeated]
;

; Code interval begins at 0x017116
017116: 302A0088                 move.w  ($88,A2), D0
01711A: 0C40000A                 cmpi.w  #$a, D0
01711E: 6C04                     bge     $17124
017120: 303C000A                 move.w  #$a, D0
017124: E648                     lsr.w   #3, D0
017126: D06A0058                 add.w   ($58,A2), D0
01712A: B046                     cmp.w   D6, D0
01712C: 6502                     bcs     $17130
01712E: 4240                     clr.w   D0
017130: 35400058                 move.w  D0, ($58,A2)
017134: 02400078                 andi.w  #$78, D0
017138: 082A00060001             btst    #$6, ($1,A2)
01713E: 6720                     beq     $17160
017140: 7265                     moveq   #$65, D1
017142: 4A00                     tst.b   D0
017144: 6708                     beq     $1714e
017146: 0C000028                 cmpi.b  #$28, D0
01714A: 6614                     bne     $17160
01714C: 5241                     addq.w  #1, D1
01714E: B02D0842                 cmp.b   ($842,A5), D0
017152: 670C                     beq     $17160
017154: 1B400842                 move.b  D0, ($842,A5)
017158: 3F01                     move.w  D1, -(A7)
01715A: 4EB81886                 jsr     $1886.w
01715E: 548F                     addq.l  #2, A7
017160: 322A005E                 move.w  ($5e,A2), D1
017164: 06010010                 addi.b  #$10, D1
017168: EA49                     lsr.w   #5, D1
01716A: D041                     add.w   D1, D0
01716C: D045                     add.w   D5, D0

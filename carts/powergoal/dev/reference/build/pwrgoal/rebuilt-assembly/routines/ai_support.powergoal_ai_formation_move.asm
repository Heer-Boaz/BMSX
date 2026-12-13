; powergoal_ai_formation_move
; C: logic/recovered_ai_support.c :: powergoal_ai_formation_move
; Contract: reconstructed; source SHA256: be70f8f33c2571cf7db773dff6c90743726a7abbe90efed5b8c591509d3eb22b
; Program SHA256: 3e8f8cfb966374c0941b50931986ef3ab346eab99a86c07e055c1386a4e9ed2d
; Entries: 0x033236
; The original call170ac stores the chosen angle in actor+5c before the separately mapped facing helper170b0. This prefix is translated inline in this C caller.
; Validation: build/pwrgoal/ai-support/validation.json [historical attestation only; original execution not repeated]
;

; Code interval begins at 0x0170ac
0170AC: 3540005C                 move.w  D0, ($5c,A2)

; Code interval begins at 0x033236
033236: 4CAA000300CC             movem.w ($cc,A2), D0-D1
03323C: 906A0006                 sub.w   ($6,A2), D0
033240: 926A0008                 sub.w   ($8,A2), D1
033244: 4EB90002BC1C             jsr     $2bc1c.l
03324A: 3540005C                 move.w  D0, ($5c,A2)
03324E: E849                     lsr.w   #4, D1
033250: 7003                     moveq   #$3, D0
033252: 4A6A0088                 tst.w   ($88,A2)
033256: 6620                     bne     $33278
033258: 526A0058                 addq.w  #1, ($58,A2)
03325C: 0C6A001E0058             cmpi.w  #$1e, ($58,A2)
033262: 6518                     bcs     $3327c
033264: 302A0072                 move.w  ($72,A2), D0
033268: E048                     lsr.w   #8, D0
03326A: 4440                     neg.w   D0
03326C: 06400014                 addi.w  #$14, D0
033270: 0C400006                 cmpi.w  #$6, D0
033274: 6C02                     bge     $33278
033276: 7006                     moveq   #$6, D0
033278: B240                     cmp.w   D0, D1
03327A: 6220                     bhi     $3329c
03327C: 426A005A                 clr.w   ($5a,A2)
033280: 082A00010001             btst    #$1, ($1,A2)
033286: 67FFFFFFC882             beq     $2fb0a; (2+)
03328C: 302A0070                 move.w  ($70,A2), D0
033290: 4EB9000170AC             jsr     $170ac.l
033296: 4EF900032E78             jmp     $32e78.l
03329C: 0C410010                 cmpi.w  #$10, D1
0332A0: 63000082                 bls     $33324
0332A4: 4A2D3B48                 tst.b   ($3b48,A5)
0332A8: 6A02                     bpl     $332ac
0332AA: E249                     lsr.w   #1, D1
0332AC: 4A6A005A                 tst.w   ($5a,A2)
0332B0: 6B06                     bmi     $332b8
0332B2: 536A005A                 subq.w  #1, ($5a,A2)
0332B6: 6A72                     bpl     $3332a
0332B8: 302A0040                 move.w  ($40,A2), D0
0332BC: 5640                     addq.w  #3, D0
0332BE: 342A004C                 move.w  ($4c,A2), D2
0332C2: 064200B0                 addi.w  #$b0, D2
0332C6: 0C420160                 cmpi.w  #$160, D2
0332CA: 6302                     bls     $332ce
0332CC: 5840                     addq.w  #4, D0
0332CE: B041                     cmp.w   D1, D0
0332D0: 6402                     bcc     $332d4
0332D2: 3200                     move.w  D0, D1
0332D4: 926A0088                 sub.w   ($88,A2), D1
0332D8: E841                     asr.w   #4, D1
0332DA: 6602                     bne     $332de
0332DC: 7201                     moveq   #$1, D1
0332DE: D36A0088                 add.w   D1, ($88,A2)
0332E2: B06A0088                 cmp.w   ($88,A2), D0
0332E6: 6404                     bcc     $332ec
0332E8: 35400088                 move.w  D0, ($88,A2)
0332EC: 302A005C                 move.w  ($5c,A2), D0
0332F0: 322D8114                 move.w  (-$7eec,A5), D1
0332F4: 02410003                 andi.w  #$3, D1
0332F8: 6606                     bne     $33300
0332FA: 3540000C                 move.w  D0, ($c,A2)
0332FE: 6004                     bra     $33304
033300: 302A000C                 move.w  ($c,A2), D0
033304: 4EB9000170B0             jsr     $170b0.l
03330A: 4EB900016F38             jsr     $16f38.l
033310: 4EB9000050F0             jsr     $50f0.l
033316: 0C400001                 cmpi.w  #$1, D0
03331A: 6302                     bls     $3331e
03331C: 7001                     moveq   #$1, D0
03331E: 4EF900017AA4             jmp     $17aa4.l
033324: 357C0008005A             move.w  #$8, ($5a,A2)
03332A: E249                     lsr.w   #1, D1
03332C: 926A0088                 sub.w   ($88,A2), D1
033330: E841                     asr.w   #4, D1
033332: 6602                     bne     $33336
033334: 7201                     moveq   #$1, D1
033336: D36A0088                 add.w   D1, ($88,A2)
03333A: 302A005C                 move.w  ($5c,A2), D0
03333E: 322D8114                 move.w  (-$7eec,A5), D1
033342: 02410003                 andi.w  #$3, D1
033346: 6606                     bne     $3334e
033348: 3540000C                 move.w  D0, ($c,A2)
03334C: 6004                     bra     $33352
03334E: 302A000C                 move.w  ($c,A2), D0
033352: 4EB9000170B0             jsr     $170b0.l
033358: 4EB900016F38             jsr     $16f38.l
03335E: 4EB9000050F0             jsr     $50f0.l
033364: 4A2A0060                 tst.b   ($60,A2)
033368: 67FFFFFFFA72             beq     $32ddc; (2+)
03336E: 4EF90002FB0A             jmp     $2fb0a.l

; Direct uncurved standing/jumping shot or pass
; C: logic/recovered_front_ball.c :: launch
; Contract: factored-helper; source SHA256: 98eefbe9729637dcde177d8673632e162d7c64f8e9f550a732ecabbb645ba6d6
; Program SHA256: 3e8f8cfb966374c0941b50931986ef3ab346eab99a86c07e055c1386a4e9ed2d
; Entries: 0x0318f8, 0x031924, 0x031af8, 0x031b24
; Shot angle303ba; bit4 set selects speed63(decimal) and vertical FFE00000(standing)/FFDF0000(jump); bit4 clear selects speed65(decimal) and vertical000D8000(standing)/000B8000(jump). Pass bit5 set: distance500,speed34(decimal); otherwise900,speed42(decimal). Direct2afa6/2b0e2 clear curve and request one sound69/68. No32f92/32f42 curve wrapper. Ownership is tested before the held phase and again after the extra shot yield.
; Validation: build/pwrgoal/front-ball/validation.json [historical attestation only; original execution not repeated]
;

; Code interval begins at 0x0318f8
0318F8: 302A005C                 move.w  ($5c,A2), D0
0318FC: 4EB9000303BA             jsr     $303ba.l
031902: 082A00040029             btst    #$4, ($29,A2)
031908: 670A                     beq     $31914
03190A: 723F                     moveq   #$3f, D1
03190C: 243CFFE00000             move.l  #$ffe00000, D2
031912: 6008                     bra     $3191c
031914: 7241                     moveq   #$41, D1
031916: 243C000D8000             move.l  #$d8000, D2
03191C: 4EB90002AFA6             jsr     $2afa6.l
031922: 6020                     bra     $31944
031924: 302A005C                 move.w  ($5c,A2), D0
031928: 082A00050029             btst    #$5, ($29,A2)
03192E: 6708                     beq     $31938
031930: 323C0500                 move.w  #$500, D1
031934: 7422                     moveq   #$22, D2
031936: 6006                     bra     $3193e
031938: 323C0900                 move.w  #$900, D1
03193C: 742A                     moveq   #$2a, D2
03193E: 4EB90002B0E2             jsr     $2b0e2.l

; Code interval begins at 0x031af8
031AF8: 302A005C                 move.w  ($5c,A2), D0
031AFC: 4EB9000303BA             jsr     $303ba.l
031B02: 082A00040029             btst    #$4, ($29,A2)
031B08: 670A                     beq     $31b14
031B0A: 723F                     moveq   #$3f, D1
031B0C: 243CFFDF0000             move.l  #$ffdf0000, D2
031B12: 6008                     bra     $31b1c
031B14: 7241                     moveq   #$41, D1
031B16: 243C000B8000             move.l  #$b8000, D2
031B1C: 4EB90002AFA6             jsr     $2afa6.l
031B22: 6020                     bra     $31b44
031B24: 302A005C                 move.w  ($5c,A2), D0
031B28: 082A00050029             btst    #$5, ($29,A2)
031B2E: 6708                     beq     $31b38
031B30: 323C0500                 move.w  #$500, D1
031B34: 7422                     moveq   #$22, D2
031B36: 6006                     bra     $31b3e
031B38: 323C0900                 move.w  #$900, D1
031B3C: 742A                     moveq   #$2a, D2
031B3E: 4EB90002B0E2             jsr     $2b0e2.l

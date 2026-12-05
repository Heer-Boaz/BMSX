; Ground179d0 andheight179c4 body plus independentgroundshadow
; C: logic/recovered_front_ball.c :: powergoal_front_ball_images
; Contract: reconstructed; source SHA256: 98eefbe9729637dcde177d8673632e162d7c64f8e9f550a732ecabbb645ba6d6
; Program SHA256: 3e8f8cfb966374c0941b50931986ef3ab346eab99a86c07e055c1386a4e9ed2d
; Entries: 0x031c1a, 0x031c32
; Original unsigned wrapped clip:(x+224)<448,(y+128)<384. A rejected body does not suppress the shadow request. LOD0 always keeps word0/raw scale; nonzero LOD and raw scale<20000 select word3 and double conversion scale. Actor+54 stores raw scale only if visible; cache+4c/+4e/+50 is always written. ADD.B16/LSR.W5 preserves the facing high byte, then adds pose<<3 and base. Full actor+20 renderword is retained; shadow3d5/word0. C image function is read-only; projection and cache writes are a host boundary.
; Validation: build/pwrgoal/front-ball/validation.json [historical attestation only; original execution not repeated]
;

; Code interval begins at 0x0177fa
0177FA: 4CAA000C0006             movem.w ($6,A2), D2-D3
017800: 3F05                     move.w  D5, -(A7)
017802: 4EB84580                 jsr     $4580.w
017806: 4EB84716                 jsr     $4716.w
01780A: 3A1F                     move.w  (A7)+, D5
01780C: 203C000003D5             move.l  #$3d5, D0
017812: D045                     add.w   D5, D0
017814: 4EF83220                 jmp     $3220.w

; Code interval begins at 0x0179c4
0179C4: 4CAA001C0006             movem.w ($6,A2), D2-D4
0179CA: 4EB845FA                 jsr     $45fa.w
0179CE: 600A                     bra     $179da
0179D0: 4CAA000C0006             movem.w ($6,A2), D2-D3
0179D6: 4EB84580                 jsr     $4580.w
0179DA: 3202                     move.w  D2, D1
0179DC: 064100E0                 addi.w  #$e0, D1
0179E0: 0C4101C0                 cmpi.w  #$1c0, D1
0179E4: 644C                     bcc     $17a32
0179E6: 3203                     move.w  D3, D1
0179E8: 06410080                 addi.w  #$80, D1
0179EC: 0C410180                 cmpi.w  #$180, D1
0179F0: 6440                     bcc     $17a32
0179F2: 25400054                 move.l  D0, ($54,A2)
0179F6: 322DFC48                 move.w  (-$3b8,A5), D1
0179FA: 670C                     beq     $17a08
0179FC: 0C8000020000             cmpi.l  #$20000, D0
017A02: 6404                     bcc     $17a08
017A04: D080                     add.l   D0, D0
017A06: 7203                     moveq   #$3, D1
017A08: 32331200                 move.w  (A3,D1.w*2), D1
017A0C: DA41                     add.w   D1, D5
017A0E: 4EB84730                 jsr     $4730.w
017A12: 48AA001C004C             movem.w D2-D4, ($4c,A2)
017A18: 35480052                 move.w  A0, ($52,A2)
017A1C: 302A0020                 move.w  ($20,A2), D0
017A20: 4840                     swap    D0
017A22: 302A005E                 move.w  ($5e,A2), D0
017A26: 06000010                 addi.b  #$10, D0
017A2A: EA48                     lsr.w   #5, D0
017A2C: D045                     add.w   D5, D0
017A2E: 4EF831A0                 jmp     $31a0.w
017A32: 48AA001C004C             movem.w D2-D4, ($4c,A2)
017A38: 4E75                     rts

; Code interval begins at 0x031c1a
031C1A: 3A2A005A                 move.w  ($5a,A2), D5
031C1E: E74D                     lsl.w   #3, D5
031C20: 47FA0028                 lea     ($28,PC) ; ($31c4a), A3
031C24: 4EB9000179D0             jsr     $179d0.l
031C2A: 7A00                     moveq   #$0, D5
031C2C: 4EF9000177FA             jmp     $177fa.l
031C32: 3A2A005A                 move.w  ($5a,A2), D5
031C36: E74D                     lsl.w   #3, D5
031C38: 47FA0010                 lea     ($10,PC) ; ($31c4a), A3
031C3C: 4EB9000179C4             jsr     $179c4.l
031C42: 7A00                     moveq   #$0, D5
031C44: 4EF9000177FA             jmp     $177fa.l

; ROM DATA 0x031c4a..0x031c52 exclusive: Four LOD/image bases115a,115a,115a,180c; LOD0 keeps word0, nonzero LOD and raw scale<20000 select word3
; SHA256 67dd3e0edd33b784e56a48543de7a4f0d19bda98e3615d13dbbf9584769cea1f
031C4A: 115A115A115A180C                 dc.w $115A, $115A, $115A, $180C

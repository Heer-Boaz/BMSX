; Goal callback lists, original PEA tails and delayed sound/camera workers
; C: logic/recovered_goal_actor.c :: powergoal_goal_worker_tick
; Contract: coroutine; source SHA256: 5bb8f7ee5664b5c7185e0c49f53ea9ba330cbc5a8b5d93e4680e4839bdf529f2
; Program SHA256: 3e8f8cfb966374c0941b50931986ef3ab346eab99a86c07e055c1386a4e9ed2d
; Entries: 0x00cd64, 0x00cd76, 0x00f4f6, 0x00f538, 0x00f682, 0x00f694
; Signed list count and actual b8a carry determine early task exit; no off-by-one correction. OriginalPEA0(PC) really pushes cd66/cd78 inside its own instruction, independently confirmed by MAME. If a list yields, next native tick reports that literal RTS target rather than inventing a repaired loop. Natural goal003 executes both workers with negative counts and no retry yields. Other workers preserve1/15/60 waits, current soundword at release, normal camera and official callback24 retry.
; Validation: build/pwrgoal/goal-actor/validation.json [historical attestation only; original execution not repeated]
;

; Code interval begins at 0x006ea0
006EA0: 3F3C0036                 move.w  #$36, -(A7)
006EA4: 4EB80A80                 jsr     $a80.w
006EA8: 544F                     addq.w  #2, A7
006EAA: 3B7C00680138             move.w  #$68, ($138,A5)
006EB0: 3B7C0058013A             move.w  #$58, ($13a,A5)
006EB6: 6008                     bra     $6ec0

; Code interval begins at 0x006ec0
006EC0: 08ED0006013E             bset    #$6, ($13e,A5)
006EC6: 4E75                     rts

; Code interval begins at 0x00cd64
00CD64: 487A0000                 pea     ($0,PC) ; ($cd66)
00CD68: 43ED06F2                 lea     ($6f2,A5), A1
00CD6C: 322D06F0                 move.w  ($6f0,A5), D1
00CD70: 6A12                     bpl     $cd84
00CD72: 4EF80B18                 jmp     $b18.w
00CD76: 487A0000                 pea     ($0,PC) ; ($cd78)
00CD7A: 43ED0736                 lea     ($736,A5), A1
00CD7E: 322D0734                 move.w  ($734,A5), D1
00CD82: 6BEE                     bmi     $cd72
00CD84: 3401                     move.w  D1, D2
00CD86: 2059                     movea.l (A1)+, A0
00CD88: 3019                     move.w  (A1)+, D0
00CD8A: 6728                     beq     $cdb4
00CD8C: 4A50                     tst.w   (A0)
00CD8E: 6F24                     ble     $cdb4
00CD90: 4A68000A                 tst.w   ($a,A0)
00CD94: 661E                     bne     $cdb4
00CD96: 08E80000003D             bset    #$0, ($3d,A0)
00CD9C: 3140003E                 move.w  D0, ($3e,A0)
00CDA0: 3F280022                 move.w  ($22,A0), -(A7)
00CDA4: 4EB80B8A                 jsr     $b8a.w
00CDA8: 544F                     addq.w  #2, A7
00CDAA: 6508                     bcs     $cdb4
00CDAC: 5342                     subq.w  #1, D2
00CDAE: 6FFFFFFF3D68             ble     $b18; (2+)
00CDB4: 51C9FFD0                 dbra    D1, $cd86
00CDB8: 3F3C0001                 move.w  #$1, -(A7)
00CDBC: 4EB80974                 jsr     $974.w
00CDC0: 544F                     addq.w  #2, A7
00CDC2: 4E75                     rts

; Code interval begins at 0x00f4f6
00F4F6: 302D39CA                 move.w  ($39ca,A5), D0
00F4FA: D06D3A4A                 add.w   ($3a4a,A5), D0
00F4FE: 5340                     subq.w  #1, D0
00F500: 6606                     bne     $f508
00F502: 3B7C00BE0786             move.w  #$be, ($786,A5)
00F508: 4A2D06ED                 tst.b   ($6ed,A5)
00F50C: 6706                     beq     $f514
00F50E: 3B7C00BE0786             move.w  #$be, ($786,A5)
00F514: 4A2D06EC                 tst.b   ($6ec,A5)
00F518: 6706                     beq     $f520
00F51A: 3B7C00BA0786             move.w  #$ba, ($786,A5)
00F520: 3F3C000F                 move.w  #$f, -(A7)
00F524: 4EB80974                 jsr     $974.w
00F528: 544F                     addq.w  #2, A7
00F52A: 3F2D0786                 move.w  ($786,A5), -(A7)
00F52E: 4EB81886                 jsr     $1886.w
00F532: 548F                     addq.l  #2, A7
00F534: 4EF80B18                 jmp     $b18.w
00F538: 3F3C0001                 move.w  #$1, -(A7)
00F53C: 4EB80974                 jsr     $974.w
00F540: 544F                     addq.w  #2, A7
00F542: 3F3C00B1                 move.w  #$b1, -(A7)
00F546: 4EB81886                 jsr     $1886.w
00F54A: 548F                     addq.l  #2, A7
00F54C: 4EF80B18                 jmp     $b18.w

; Code interval begins at 0x00f682
00F682: 3F3C003C                 move.w  #$3c, -(A7)
00F686: 4EB80974                 jsr     $974.w
00F68A: 544F                     addq.w  #2, A7
00F68C: 4EB86EA0                 jsr     $6ea0.w
00F690: 4EF80B18                 jmp     $b18.w
00F694: 08ED00073AC8             bset    #$7, ($3ac8,A5)
00F69A: 3F3C0024                 move.w  #$24, -(A7)
00F69E: 4EB80B8A                 jsr     $b8a.w
00F6A2: 544F                     addq.w  #2, A7
00F6A4: 640C                     bcc     $f6b2
00F6A6: 3F3C0001                 move.w  #$1, -(A7)
00F6AA: 4EB80974                 jsr     $974.w
00F6AE: 544F                     addq.w  #2, A7
00F6B0: 60E2                     bra     $f694
00F6B2: 4EF80B18                 jmp     $b18.w

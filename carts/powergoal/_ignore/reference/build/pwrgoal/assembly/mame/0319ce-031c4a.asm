0319CE: 357C FFFF 008A      move.w  #$ffff, ($8a,A2)
0319D4: 6004                bra     $319da
0319D6: 426A 008A           clr.w   ($8a,A2)
0319DA: 3B7C 0011 0836      move.w  #$11, ($836,A5)
0319E0: 08D2 0005           bset    #$5, (A2)
0319E4: 426A 0088           clr.w   ($88,A2)
0319E8: 356A 0070 005E      move.w  ($70,A2), ($5e,A2)
0319EE: 3C2A 0072           move.w  ($72,A2), D6
0319F2: EA4E                lsr.w   #5, D6
0319F4: 0C46 0014           cmpi.w  #$14, D6
0319F8: 6302                bls     $319fc
0319FA: 7C14                moveq   #$14, D6
0319FC: 426A 000A           clr.w   ($a,A2)
031A00: 426A 009A           clr.w   ($9a,A2)
031A04: 7E38                moveq   #$38, D7
031A06: 357C 0004 0058      move.w  #$4, ($58,A2)
031A0C: 357C 0003 005A      move.w  #$3, ($5a,A2)
031A12: 536A 0058           subq.w  #1, ($58,A2)
031A16: 6B10                bmi     $31a28
031A18: 4EBA 0200           jsr     ($200,PC) ; ($31c1a)
031A1C: 3F3C 0001           move.w  #$1, -(A7)
031A20: 4EB8 0974           jsr     $974.w
031A24: 544F                addq.w  #2, A7
031A26: 60EA                bra     $31a12
031A28: 357C 0000 005A      move.w  #$0, ($5a,A2)
031A2E: 4A2D 3B48           tst.b   ($3b48,A5)
031A32: 6B1E                bmi     $31a52
031A34: 4A47                tst.w   D7
031A36: 6B00 010C           bmi     $31b44
031A3A: 4EBA 01B6           jsr     ($1b6,PC) ; ($31bf2)
031A3E: 4EBA 01F2           jsr     ($1f2,PC) ; ($31c32)
031A42: 4EBA 016C           jsr     ($16c,PC) ; ($31bb0)
031A46: 3F3C 0001           move.w  #$1, -(A7)
031A4A: 4EB8 0974           jsr     $974.w
031A4E: 544F                addq.w  #2, A7
031A50: 60DC                bra     $31a2e
031A52: 357C 0003 0058      move.w  #$3, ($58,A2)
031A58: 357C 0001 005A      move.w  #$1, ($5a,A2)
031A5E: 082A 0006 0001      btst    #$6, ($1,A2)
031A64: 6700 00DE           beq     $31b44
031A68: 536A 0058           subq.w  #1, ($58,A2)
031A6C: 6B3C                bmi     $31aaa
031A6E: 4EBA 0182           jsr     ($182,PC) ; ($31bf2)
031A72: 4EBA 01BE           jsr     ($1be,PC) ; ($31c32)
031A76: 302A 005E           move.w  ($5e,A2), D0
031A7A: 0600 0010           addi.b  #$10, D0
031A7E: EA08                lsr.b   #5, D0
031A80: 4CBB 0003 0520 FF0A movem.w (-$f6,PC,D0.w*4), D0-D1
031A88: D06A 0006           add.w   ($6,A2), D0
031A8C: D26A 0008           add.w   ($8,A2), D1
031A90: 342A 000A           move.w  ($a,A2), D2
031A94: 0642 0200           addi.w  #$200, D2
031A98: 48AD 0007 3B4E      movem.w D0-D2, ($3b4e,A5)
031A9E: 3F3C 0001           move.w  #$1, -(A7)
031AA2: 4EB8 0974           jsr     $974.w
031AA6: 544F                addq.w  #2, A7
031AA8: 60B4                bra     $31a5e
031AAA: 4A6A 008A           tst.w   ($8a,A2)
031AAE: 6774                beq     $31b24
031AB0: 357C 0002 005A      move.w  #$2, ($5a,A2)
031AB6: 4EBA 013A           jsr     ($13a,PC) ; ($31bf2)
031ABA: 4EBA 0176           jsr     ($176,PC) ; ($31c32)
031ABE: 302A 005E           move.w  ($5e,A2), D0
031AC2: 0600 0010           addi.b  #$10, D0
031AC6: EA08                lsr.b   #5, D0
031AC8: 4CBB 0003 0520 FEE2 movem.w (-$11e,PC,D0.w*4), D0-D1
031AD0: D06A 0006           add.w   ($6,A2), D0
031AD4: D26A 0008           add.w   ($8,A2), D1
031AD8: 342A 000A           move.w  ($a,A2), D2
031ADC: 0642 01A0           addi.w  #$1a0, D2
031AE0: 48AD 0007 3B4E      movem.w D0-D2, ($3b4e,A5)
031AE6: 3F3C 0001           move.w  #$1, -(A7)
031AEA: 4EB8 0974           jsr     $974.w
031AEE: 544F                addq.w  #2, A7
031AF0: 082A 0006 0001      btst    #$6, ($1,A2)
031AF6: 674C                beq     $31b44
031AF8: 302A 005C           move.w  ($5c,A2), D0
031AFC: 4EB9 0003 03BA      jsr     $303ba.l
031B02: 082A 0004 0029      btst    #$4, ($29,A2)
031B08: 670A                beq     $31b14
031B0A: 723F                moveq   #$3f, D1
031B0C: 243C FFDF 0000      move.l  #$ffdf0000, D2
031B12: 6008                bra     $31b1c
031B14: 7241                moveq   #$41, D1
031B16: 243C 000B 8000      move.l  #$b8000, D2
031B1C: 4EB9 0002 AFA6      jsr     $2afa6.l
031B22: 6020                bra     $31b44
031B24: 302A 005C           move.w  ($5c,A2), D0
031B28: 082A 0005 0029      btst    #$5, ($29,A2)
031B2E: 6708                beq     $31b38
031B30: 323C 0500           move.w  #$500, D1
031B34: 7422                moveq   #$22, D2
031B36: 6006                bra     $31b3e
031B38: 323C 0900           move.w  #$900, D1
031B3C: 742A                moveq   #$2a, D2
031B3E: 4EB9 0002 B0E2      jsr     $2b0e2.l
031B44: 3006                move.w  D6, D0
031B46: E448                lsr.w   #2, D0
031B48: 9C40                sub.w   D0, D6
031B4A: 357C 0001 005A      move.w  #$1, ($5a,A2)
031B50: 4A6A 008A           tst.w   ($8a,A2)
031B54: 6706                beq     $31b5c
031B56: 357C 0002 005A      move.w  #$2, ($5a,A2)
031B5C: 4EBA 0094           jsr     ($94,PC) ; ($31bf2)
031B60: 4A6A 000A           tst.w   ($a,A2)
031B64: 6B10                bmi     $31b76
031B66: 4EBA 00CA           jsr     ($ca,PC) ; ($31c32)
031B6A: 3F3C 0001           move.w  #$1, -(A7)
031B6E: 4EB8 0974           jsr     $974.w
031B72: 544F                addq.w  #2, A7
031B74: 60E6                bra     $31b5c
031B76: 357C 0010 0058      move.w  #$10, ($58,A2)
031B7C: 357C 0003 005A      move.w  #$3, ($5a,A2)
031B82: 0892 0005           bclr    #$5, (A2)
031B86: 426A 000A           clr.w   ($a,A2)
031B8A: 426A 0004           clr.w   ($4,A2)
031B8E: 3F3C 0074           move.w  #$74, -(A7)
031B92: 4EB8 1886           jsr     $1886.w
031B96: 548F                addq.l  #2, A7
031B98: 536A 0058           subq.w  #1, ($58,A2)
031B9C: 6B10                bmi     $31bae
031B9E: 4EBA 007A           jsr     ($7a,PC) ; ($31c1a)
031BA2: 3F3C 0001           move.w  #$1, -(A7)
031BA6: 4EB8 0974           jsr     $974.w
031BAA: 544F                addq.w  #2, A7
031BAC: 60EA                bra     $31b98
031BAE: 4E75                rts
031BB0: 4A2D 3B48           tst.b   ($3b48,A5)
031BB4: 6B3A                bmi     $31bf0
031BB6: 0C6A 00F0 0072      cmpi.w  #$f0, ($72,A2)
031BBC: 6232                bhi     $31bf0
031BBE: 302A 000A           move.w  ($a,A2), D0
031BC2: 0640 0040           addi.w  #$40, D0
031BC6: B06D 3B52           cmp.w   ($3b52,A5), D0
031BCA: 6E24                bgt     $31bf0
031BCC: 0640 01E0           addi.w  #$1e0, D0
031BD0: B06D 3B52           cmp.w   ($3b52,A5), D0
031BD4: 6D1A                blt     $31bf0
031BD6: 4A6D 0090           tst.w   ($90,A5)
031BDA: 6614                bne     $31bf0
031BDC: 4EB9 0002 B22A      jsr     $2b22a.l
031BE2: 08ED 0003 3B48      bset    #$3, ($3b48,A5)
031BE8: 426D 3B6A           clr.w   ($3b6a,A5)
031BEC: 42AD 3B74           clr.l   ($3b74,A5)
031BF0: 4E75                rts
031BF2: 3546 0004           move.w  D6, ($4,A2)
031BF6: 302A 005E           move.w  ($5e,A2), D0
031BFA: 3206                move.w  D6, D1
031BFC: 4EB8 2062           jsr     $2062.w
031C00: D16A 0006           add.w   D0, ($6,A2)
031C04: D36A 0008           add.w   D1, ($8,A2)
031C08: DF6A 009A           add.w   D7, ($9a,A2)
031C0C: 302A 009A           move.w  ($9a,A2), D0
031C10: E240                asr.w   #1, D0
031C12: 3540 000A           move.w  D0, ($a,A2)
031C16: 5747                subq.w  #3, D7
031C18: 4E75                rts
031C1A: 3A2A 005A           move.w  ($5a,A2), D5
031C1E: E74D                lsl.w   #3, D5
031C20: 47FA 0028           lea     ($28,PC) ; ($31c4a), A3
031C24: 4EB9 0001 79D0      jsr     $179d0.l
031C2A: 7A00                moveq   #$0, D5
031C2C: 4EF9 0001 77FA      jmp     $177fa.l
031C32: 3A2A 005A           move.w  ($5a,A2), D5
031C36: E74D                lsl.w   #3, D5
031C38: 47FA 0010           lea     ($10,PC) ; ($31c4a), A3
031C3C: 4EB9 0001 79C4      jsr     $179c4.l
031C42: 7A00                moveq   #$0, D5
031C44: 4EF9 0001 77FA      jmp     $177fa.l

02BEF6: 7E09           moveq   #$9, D7
02BEF8: 206A 004C      movea.l ($4c,A2), A0
02BEFC: 43ED 2EC8      lea     ($2ec8,A5), A1
02BF00: 4A2A 0017      tst.b   ($17,A2)
02BF04: 6704           beq     $2bf0a
02BF06: 43ED 23C8      lea     ($23c8,A5), A1
02BF0A: 317C FFFF 0078 move.w  #$ffff, ($78,A0)
02BF10: 3010           move.w  (A0), D0
02BF12: 0800 0000      btst    #$0, D0
02BF16: 677E           beq     $2bf96
02BF18: 4CA8 0003 004C movem.w ($4c,A0), D0-D1
02BF1E: 0640 00D0      addi.w  #$d0, D0
02BF22: 0C40 01A0      cmpi.w  #$1a0, D0
02BF26: 626E           bhi     $2bf96
02BF28: 0641 0050      addi.w  #$50, D1
02BF2C: 0C41 0130      cmpi.w  #$130, D1
02BF30: 6264           bhi     $2bf96
02BF32: 7C09           moveq   #$9, D6
02BF34: 3A3C FFFF      move.w  #$ffff, D5
02BF38: 2849           movea.l A1, A4
02BF3A: 3014           move.w  (A4), D0
02BF3C: 6B3C           bmi     $2bf7a
02BF3E: 0800 0000      btst    #$0, D0
02BF42: 6736           beq     $2bf7a
02BF44: 4CAC 0003 0006 movem.w ($6,A4), D0-D1
02BF4A: 9068 0006      sub.w   ($6,A0), D0
02BF4E: 9268 0008      sub.w   ($8,A0), D1
02BF52: 3400           move.w  D0, D2
02BF54: 0642 0480      addi.w  #$480, D2
02BF58: 0C42 0900      cmpi.w  #$900, D2
02BF5C: 621C           bhi     $2bf7a
02BF5E: 3601           move.w  D1, D3
02BF60: 0643 0480      addi.w  #$480, D3
02BF64: 0C43 0900      cmpi.w  #$900, D3
02BF68: 6210           bhi     $2bf7a
02BF6A: 4EB9 0002 BC1C jsr     $2bc1c.l
02BF70: BA41           cmp.w   D1, D5
02BF72: 6506           bcs     $2bf7a
02BF74: 3800           move.w  D0, D4
02BF76: 3A01           move.w  D1, D5
02BF78: 264C           movea.l A4, A3
02BF7A: 49EC 0100      lea     ($100,A4), A4
02BF7E: 51CE FFBA      dbra    D6, $2bf3a
02BF82: 3145 0080      move.w  D5, ($80,A0)
02BF86: 6B0E           bmi     $2bf96
02BF88: 3144 007E      move.w  D4, ($7e,A0)
02BF8C: 316B 0024 0078 move.w  ($24,A3), ($78,A0)
02BF92: 214B 007A      move.l  A3, ($7a,A0)
02BF96: 41E8 0100      lea     ($100,A0), A0
02BF9A: 51CF FF6E      dbra    D7, $2bf0a
02BF9E: 082D 0006 3B48 btst    #$6, ($3b48,A5)
02BFA4: 56C0           sne     D0
02BFA6: B02A 0017      cmp.b   ($17,A2), D0
02BFAA: 6706           beq     $2bfb2
02BFAC: 50EA 0018      st      ($18,A2)
02BFB0: 6014           bra     $2bfc6
02BFB2: 4A2A 0018      tst.b   ($18,A2)
02BFB6: 670E           beq     $2bfc6
02BFB8: 51EA 0018      sf      ($18,A2)
02BFBC: 526A 0058      addq.w  #1, ($58,A2)
02BFC0: 026A 0003 0058 andi.w  #$3, ($58,A2)
02BFC6: 41ED 3A48      lea     ($3a48,A5), A0
02BFCA: 4A2A 0017      tst.b   ($17,A2)
02BFCE: 6704           beq     $2bfd4
02BFD0: 41ED 39C8      lea     ($39c8,A5), A0
02BFD4: 3028 0002      move.w  ($2,A0), D0
02BFD8: 0C40 0006      cmpi.w  #$6, D0
02BFDC: 6302           bls     $2bfe0
02BFDE: 7006           moveq   #$6, D0
02BFE0: D040           add.w   D0, D0
02BFE2: 3540 001A      move.w  D0, ($1a,A2)
02BFE6: 4A2A 0018      tst.b   ($18,A2)
02BFEA: 6728           beq     $2c014
02BFEC: 4A6D 0090      tst.w   ($90,A5)
02BFF0: 6622           bne     $2c014
02BFF2: 4A2A 0019      tst.b   ($19,A2)
02BFF6: 6624           bne     $2c01c
02BFF8: 526A 0056      addq.w  #1, ($56,A2)
02BFFC: 0C6A 032A 0056 cmpi.w  #$32a, ($56,A2)
02C002: 6518           bcs     $2c01c
02C004: 50EA 0019      st      ($19,A2)
02C008: 522A 006D      addq.b  #1, ($6d,A2)
02C00C: 357C 0384 0056 move.w  #$384, ($56,A2)
02C012: 6008           bra     $2c01c
02C014: 426A 0056      clr.w   ($56,A2)
02C018: 51EA 0019      sf      ($19,A2)
02C01C: 4A2A 006C      tst.b   ($6c,A2)
02C020: 6B04           bmi     $2c026
02C022: 532A 006C      subq.b  #1, ($6c,A2)
02C026: 102A 0016      move.b  ($16,A2), D0
02C02A: 6704           beq     $2c030
02C02C: 4EBA 07BA      jsr     ($7ba,PC) ; ($2c7e8)
02C030: 7000           moveq   #$0, D0
02C032: 102A 0016      move.b  ($16,A2), D0
02C036: 4EFB 0521 0004 jmp     ([$4,PC,D0.w*4])

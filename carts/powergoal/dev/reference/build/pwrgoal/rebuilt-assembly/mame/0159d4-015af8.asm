0159D4: 257C 0010 003C 008A move.l  #$10003c, ($8a,A2)
0159DC: 357C 0008 0088      move.w  #$8, ($88,A2)
0159E2: 356A 005C 005E      move.w  ($5c,A2), ($5e,A2)
0159E8: 6036                bra     $15a20
0159EA: 257C 0020 003E 008A move.l  #$20003e, ($8a,A2)
0159F2: 6008                bra     $159fc
0159F4: 257C 002E 0040 008A move.l  #$2e0040, ($8a,A2)
0159FC: 357C 0008 0088      move.w  #$8, ($88,A2)
015A02: 356A 005C 005E      move.w  ($5c,A2), ($5e,A2)
015A08: 4A2A 0094           tst.b   ($94,A2)
015A0C: 6706                beq     $15a14
015A0E: 426A 0094           clr.w   ($94,A2)
015A12: 600C                bra     $15a20
015A14: 47FA FFB6           lea     (-$4a,PC) ; ($159cc), A3
015A18: 49FA 00DE           lea     ($de,PC) ; ($15af8), A4
015A1C: 4EBA 1904           jsr     ($1904,PC) ; ($17322)
015A20: 3B7C 0011 0836      move.w  #$11, ($836,A5)
015A26: 08D2 0005           bset    #$5, (A2)
015A2A: 4A2D 0126           tst.b   ($126,A5)
015A2E: 6608                bne     $15a38
015A30: 082A 0006 0001      btst    #$6, ($1,A2)
015A36: 6704                beq     $15a3c
015A38: 6100 001A           bsr     $15a54
015A3C: 47FA FF86           lea     (-$7a,PC) ; ($159c4), A3
015A40: 49FA 00C0           lea     ($c0,PC) ; ($15b02), A4
015A44: 4EBA 18DC           jsr     ($18dc,PC) ; ($17322)
015A48: 0892 0005           bclr    #$5, (A2)
015A4C: 426A 0092           clr.w   ($92,A2)
015A50: 6000 F156           bra     $14ba8
015A54: 6100 F2BE           bsr     $14d14
015A58: 302A 005E           move.w  ($5e,A2), D0
015A5C: 323C 0040           move.w  #$40, D1
015A60: 4EB8 2062           jsr     $2062.w
015A64: D06A 0006           add.w   ($6,A2), D0
015A68: D26A 0008           add.w   ($8,A2), D1
015A6C: 48AD 0003 3B4E      movem.w D0-D1, ($3b4e,A5)
015A72: 426D 3B52           clr.w   ($3b52,A5)
015A76: 302A 005E           move.w  ($5e,A2), D0
015A7A: 4EB9 0003 03BA      jsr     $303ba.l
015A80: 322A 008C           move.w  ($8c,A2), D1
015A84: 242A 008A           move.l  ($8a,A2), D2
015A88: 4242                clr.w   D2
015A8A: 0CAA 002E 0040 008A cmpi.l  #$2e0040, ($8a,A2)
015A92: 660C                bne     $15aa0
015A94: 3F3C 0069           move.w  #$69, -(A7)
015A98: 4EB8 1886           jsr     $1886.w
015A9C: 548F                addq.l  #2, A7
015A9E: 600A                bra     $15aaa
015AA0: 3F3C 0069           move.w  #$69, -(A7)
015AA4: 4EB8 1886           jsr     $1886.w
015AA8: 548F                addq.l  #2, A7
015AAA: 162A 005F           move.b  ($5f,A2), D3
015AAE: 962A 005D           sub.b   ($5d,A2), D3
015AB2: 0603 0060           addi.b  #$60, D3
015AB6: 0C03 0040           cmpi.b  #$40, D3
015ABA: 620E                bhi     $15aca
015ABC: 4EB9 0002 AF9E      jsr     $2af9e.l
015AC2: 356A 005E 005C      move.w  ($5e,A2), ($5c,A2)
015AC8: 4E75                rts
015ACA: 162A 005F           move.b  ($5f,A2), D3
015ACE: 962A 005D           sub.b   ($5d,A2), D3
015AD2: 0603 00E0           addi.b  #-$20, D3
015AD6: 0C03 0040           cmpi.b  #$40, D3
015ADA: 620E                bhi     $15aea
015ADC: 4EB9 0002 AF96      jsr     $2af96.l
015AE2: 356A 005E 005C      move.w  ($5e,A2), ($5c,A2)
015AE8: 4E75                rts
015AEA: 4EB9 0002 AFB4      jsr     $2afb4.l
015AF0: 356A 005E 005C      move.w  ($5e,A2), ($5c,A2)
015AF6: 4E75                rts

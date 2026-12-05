; Balcontact onder het lage-snelheidscontract
; C: logic/recovered_ball_control.c :: powergoal_collect_slow_ball
; Contract: partial; source SHA256: f81182cc7e62442b352a138064c1beb8fe39c61b0b2d22f0a573c9c07a3ee21f
; Program SHA256: 3e8f8cfb966374c0941b50931986ef3ab346eab99a86c07e055c1386a4e9ed2d
; Entries: 0x02aa74
; De getoonde oorspronkelijke contactroutine bevat ook snelle reacties. Deze C-functie heeft uitsluitend het expliciete contract ball.speed<=16. De volledige fielder-contactport staat in recovered_contact.c.
; Validation: build/pwrgoal/ball-control/validation.json [historical attestation only; original execution not repeated]
;

; Code interval begins at 0x02aa74
02AA74: 4A6D0090                 tst.w   ($90,A5)
02AA78: 66000190                 bne     $2ac0a
02AA7C: 4A12                     tst.b   (A2)
02AA7E: 6B00018A                 bmi     $2ac0a
02AA82: 0C6A0008003C             cmpi.w  #$8, ($3c,A2)
02AA88: 65000180                 bcs     $2ac0a
02AA8C: 41ED23C8                 lea     ($23c8,A5), A0
02AA90: 4EBA000A                 jsr     ($a,PC) ; ($2aa9c)
02AA94: 6702                     beq     $2aa98
02AA96: 4E75                     rts
02AA98: 41ED2EC8                 lea     ($2ec8,A5), A0
02AA9C: 7409                     moveq   #$9, D2
02AA9E: 1612                     move.b  (A2), D3
02AAA0: 382A000A                 move.w  ($a,A2), D4
02AAA4: 3A2A0022                 move.w  ($22,A2), D5
02AAA8: 3010                     move.w  (A0), D0
02AAAA: 0240A041                 andi.w  #$a041, D0
02AAAE: 0C400001                 cmpi.w  #$1, D0
02AAB2: 6600014E                 bne     $2ac02
02AAB6: 3004                     move.w  D4, D0
02AAB8: 9068000A                 sub.w   ($a,A0), D0
02AABC: 0C4001C0                 cmpi.w  #$1c0, D0
02AAC0: 62000140                 bhi     $2ac02
02AAC4: 08030000                 btst    #$0, D3
02AAC8: 6706                     beq     $2aad0
02AACA: 303C0180                 move.w  #$180, D0
02AACE: 6024                     bra     $2aaf4
02AAD0: 08030006                 btst    #$6, D3
02AAD4: 56C0                     sne     D0
02AAD6: 08100000                 btst    #$0, (A0)
02AADA: 56C1                     sne     D1
02AADC: B101                     eor.b   D0, D1
02AADE: 6706                     beq     $2aae6
02AAE0: 303C0080                 move.w  #$80, D0
02AAE4: 600E                     bra     $2aaf4
02AAE6: 303C00A0                 move.w  #$a0, D0
02AAEA: 0C450028                 cmpi.w  #$28, D5
02AAEE: 6304                     bls     $2aaf4
02AAF0: 303C00B0                 move.w  #$b0, D0
02AAF4: B0680072                 cmp.w   ($72,A0), D0
02AAF8: 65000108                 bcs     $2ac02
02AAFC: 0C450010                 cmpi.w  #$10, D5
02AB00: 620A                     bhi     $2ab0c
02AB02: 3568005E0020             move.w  ($5e,A0), ($20,A2)
02AB08: 600000B8                 bra     $2abc2
02AB0C: 08120000                 btst    #$0, (A2)
02AB10: 660000C6                 bne     $2abd8
02AB14: 4A01                     tst.b   D1
02AB16: 6700007E                 beq     $2ab96
02AB1A: 302A003E                 move.w  ($3e,A2), D0
02AB1E: 6B76                     bmi     $2ab96
02AB20: 322DE860                 move.w  (-$17a0,A5), D1
02AB24: 0241000F                 andi.w  #$f, D1
02AB28: D2280047                 add.b   ($47,A0), D1
02AB2C: B240                     cmp.w   D0, D1
02AB2E: 6466                     bcc     $2ab96
02AB30: 0C450022                 cmpi.w  #$22, D5
02AB34: 6360                     bls     $2ab96
02AB36: 082D0000E860             btst    #$0, (-$17a0,A5)
02AB3C: 6658                     bne     $2ab96
02AB3E: 08E80002003D             bset    #$2, ($3d,A0)
02AB44: 302A0020                 move.w  ($20,A2), D0
02AB48: 06000080                 addi.b  #-$80, D0
02AB4C: 3140005E                 move.w  D0, ($5e,A0)
02AB50: 3F280022                 move.w  ($22,A0), -(A7)
02AB54: 4EB80B8A                 jsr     $b8a.w
02AB58: 544F                     addq.w  #2, A7
02AB5A: 3F3C006F                 move.w  #$6f, -(A7)
02AB5E: 4EB81886                 jsr     $1886.w
02AB62: 548F                     addq.l  #2, A7
02AB64: 2B481B8E                 move.l  A0, ($1b8e,A5)
02AB68: 7000                     moveq   #$0, D0
02AB6A: 102DE860                 move.b  (-$17a0,A5), D0
02AB6E: 7200                     moveq   #$0, D1
02AB70: 122DE861                 move.b  (-$179f,A5), D1
02AB74: 064101A0                 addi.w  #$1a0, D1
02AB78: 3405                     move.w  D5, D2
02AB7A: E44A                     lsr.w   #2, D2
02AB7C: 0C42000C                 cmpi.w  #$c, D2
02AB80: 6206                     bhi     $2ab88
02AB82: 740C                     moveq   #$c, D2
02AB84: 04410060                 subi.w  #$60, D1
02AB88: 4EBA062E                 jsr     ($62e,PC) ; ($2b1b8)
02AB8C: 3B7C00080836             move.w  #$8, ($836,A5)
02AB92: 70FF                     moveq   #-$1, D0
02AB94: 4E75                     rts
02AB96: 08E80001003D             bset    #$1, ($3d,A0)
02AB9C: 4A6D1B88                 tst.w   ($1b88,A5)
02ABA0: 6A06                     bpl     $2aba8
02ABA2: 0C450024                 cmpi.w  #$24, D5
02ABA6: 6310                     bls     $2abb8
02ABA8: 302A0020                 move.w  ($20,A2), D0
02ABAC: 06000080                 addi.b  #-$80, D0
02ABB0: 3140005E                 move.w  D0, ($5e,A0)
02ABB4: 3140005C                 move.w  D0, ($5c,A0)
02ABB8: 3F280022                 move.w  ($22,A0), -(A7)
02ABBC: 4EB80B8A                 jsr     $b8a.w
02ABC0: 544F                     addq.w  #2, A7
02ABC2: 224A                     movea.l A2, A1
02ABC4: 2448                     movea.l A0, A2
02ABC6: 4EBA0662                 jsr     ($662,PC) ; ($2b22a)
02ABCA: 2449                     movea.l A1, A2
02ABCC: 426A0022                 clr.w   ($22,A2)
02ABD0: 42AA002C                 clr.l   ($2c,A2)
02ABD4: 70FF                     moveq   #-$1, D0
02ABD6: 4E75                     rts
02ABD8: 4A01                     tst.b   D1
02ABDA: 672E                     beq     $2ac0a
02ABDC: 08E80002003D             bset    #$2, ($3d,A0)
02ABE2: 302A0020                 move.w  ($20,A2), D0
02ABE6: 06000080                 addi.b  #-$80, D0
02ABEA: 3140005E                 move.w  D0, ($5e,A0)
02ABEE: 3F280022                 move.w  ($22,A0), -(A7)
02ABF2: 4EB80B8A                 jsr     $b8a.w
02ABF6: 544F                     addq.w  #2, A7
02ABF8: 3F3C006F                 move.w  #$6f, -(A7)
02ABFC: 4EB81886                 jsr     $1886.w
02AC00: 548F                     addq.l  #2, A7
02AC02: 41E80100                 lea     ($100,A0), A0
02AC06: 51CAFEA0                 dbra    D2, $2aaa8
02AC0A: 7000                     moveq   #$0, D0
02AC0C: 4E75                     rts

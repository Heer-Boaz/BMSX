02D662: 082A 0000 0001 btst    #$0, ($1,A2)
02D668: 6700 0082      beq     $2d6ec
02D66C: 2F02           move.l  D2, -(A7)
02D66E: 226A 0066      movea.l ($66,A2), A1
02D672: 2069 004C      movea.l ($4c,A1), A0
02D676: 7000           moveq   #$0, D0
02D678: B5C8           cmpa.l  A0, A2
02D67A: 6716           beq     $2d692
02D67C: 0828 0000 0001 btst    #$0, ($1,A0)
02D682: 6702           beq     $2d686
02D684: 5240           addq.w  #1, D0
02D686: 0C40 0002      cmpi.w  #$2, D0
02D68A: 642E           bcc     $2d6ba
02D68C: 41E8 0100      lea     ($100,A0), A0
02D690: 60E6           bra     $2d678
02D692: 0C40 0002      cmpi.w  #$2, D0
02D696: 6422           bcc     $2d6ba
02D698: 4A40           tst.w   D0
02D69A: 6622           bne     $2d6be
02D69C: 122D 1B9E      move.b  ($1b9e,A5), D1
02D6A0: 1429 0017      move.b  ($17,A1), D2
02D6A4: B302           eor.b   D1, D2
02D6A6: 6616           bne     $2d6be
02D6A8: 3200           move.w  D0, D1
02D6AA: 4EB9 0002 B22A jsr     $2b22a.l
02D6B0: 08ED 0003 3B48 bset    #$3, ($3b48,A5)
02D6B6: 3001           move.w  D1, D0
02D6B8: 6004           bra     $2d6be
02D6BA: 302A 0024      move.w  ($24,A2), D0
02D6BE: 3211           move.w  (A1), D1
02D6C0: 41FB 1720 1C7E lea     ($1c7e,PC,D1.w*8), A0
02D6C6: 1229 0017      move.b  ($17,A1), D1
02D6CA: 142D 1B9E      move.b  ($1b9e,A5), D2
02D6CE: B302           eor.b   D1, D2
02D6D0: 6702           beq     $2d6d4
02D6D2: 5888           addq.l  #4, A0
02D6D4: 2050           movea.l (A0), A0
02D6D6: 4CB0 0003 0400 movem.w (A0,D0.w*4), D0-D1
02D6DC: 0812 0000      btst    #$0, (A2)
02D6E0: 6704           beq     $2d6e6
02D6E2: 4440           neg.w   D0
02D6E4: 4441           neg.w   D1
02D6E6: 0641 1000      addi.w  #$1000, D1
02D6EA: 241F           move.l  (A7)+, D2
02D6EC: 4E75           rts

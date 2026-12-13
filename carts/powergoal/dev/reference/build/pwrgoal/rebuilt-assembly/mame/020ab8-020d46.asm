020AB8: 0812 0000           btst    #$0, (A2)
020ABC: 6756                beq     $20b14
020ABE: 4A6D FC48           tst.w   (-$3b8,A5)
020AC2: 660A                bne     $20ace
020AC4: 257C 0002 235C 00E6 move.l  #$2235c, ($e6,A2)
020ACC: 601A                bra     $20ae8
020ACE: 0C6D 0001 FC48      cmpi.w  #$1, (-$3b8,A5)
020AD4: 660A                bne     $20ae0
020AD6: 257C 0002 235C 00E6 move.l  #$2235c, ($e6,A2)
020ADE: 6008                bra     $20ae8
020AE0: 257C 0002 235C 00E6 move.l  #$2235c, ($e6,A2)
020AE8: 4A6D FC48           tst.w   (-$3b8,A5)
020AEC: 660A                bne     $20af8
020AEE: 257C 0002 25D0 00F6 move.l  #$225d0, ($f6,A2)
020AF6: 601A                bra     $20b12
020AF8: 0C6D 0001 FC48      cmpi.w  #$1, (-$3b8,A5)
020AFE: 660A                bne     $20b0a
020B00: 257C 0002 25D0 00F6 move.l  #$225d0, ($f6,A2)
020B08: 6008                bra     $20b12
020B0A: 257C 0002 25D0 00F6 move.l  #$225d0, ($f6,A2)
020B12: 4E75                rts
020B14: 4A6D FC48           tst.w   (-$3b8,A5)
020B18: 660A                bne     $20b24
020B1A: 257C 0002 2394 00E6 move.l  #$22394, ($e6,A2)
020B22: 601A                bra     $20b3e
020B24: 0C6D 0001 FC48      cmpi.w  #$1, (-$3b8,A5)
020B2A: 660A                bne     $20b36
020B2C: 257C 0002 2394 00E6 move.l  #$22394, ($e6,A2)
020B34: 6008                bra     $20b3e
020B36: 257C 0002 2394 00E6 move.l  #$22394, ($e6,A2)
020B3E: 4A6D FC48           tst.w   (-$3b8,A5)
020B42: 660A                bne     $20b4e
020B44: 257C 0002 25EA 00F6 move.l  #$225ea, ($f6,A2)
020B4C: 601A                bra     $20b68
020B4E: 0C6D 0001 FC48      cmpi.w  #$1, (-$3b8,A5)
020B54: 660A                bne     $20b60
020B56: 257C 0002 25EA 00F6 move.l  #$225ea, ($f6,A2)
020B5E: 6008                bra     $20b68
020B60: 257C 0002 25EA 00F6 move.l  #$225ea, ($f6,A2)
020B68: 4E75                rts
020B6A: 0812 0000           btst    #$0, (A2)
020B6E: 6756                beq     $20bc6
020B70: 4A6D FC48           tst.w   (-$3b8,A5)
020B74: 660A                bne     $20b80
020B76: 257C 0002 23CC 00E6 move.l  #$223cc, ($e6,A2)
020B7E: 601A                bra     $20b9a
020B80: 0C6D 0001 FC48      cmpi.w  #$1, (-$3b8,A5)
020B86: 660A                bne     $20b92
020B88: 257C 0002 23CC 00E6 move.l  #$223cc, ($e6,A2)
020B90: 6008                bra     $20b9a
020B92: 257C 0002 23CC 00E6 move.l  #$223cc, ($e6,A2)
020B9A: 4A6D FC48           tst.w   (-$3b8,A5)
020B9E: 660A                bne     $20baa
020BA0: 257C 0002 2604 00F6 move.l  #$22604, ($f6,A2)
020BA8: 601A                bra     $20bc4
020BAA: 0C6D 0001 FC48      cmpi.w  #$1, (-$3b8,A5)
020BB0: 660A                bne     $20bbc
020BB2: 257C 0002 2604 00F6 move.l  #$22604, ($f6,A2)
020BBA: 6008                bra     $20bc4
020BBC: 257C 0002 2604 00F6 move.l  #$22604, ($f6,A2)
020BC4: 4E75                rts
020BC6: 4A6D FC48           tst.w   (-$3b8,A5)
020BCA: 660A                bne     $20bd6
020BCC: 257C 0002 23EC 00E6 move.l  #$223ec, ($e6,A2)
020BD4: 601A                bra     $20bf0
020BD6: 0C6D 0001 FC48      cmpi.w  #$1, (-$3b8,A5)
020BDC: 660A                bne     $20be8
020BDE: 257C 0002 23EC 00E6 move.l  #$223ec, ($e6,A2)
020BE6: 6008                bra     $20bf0
020BE8: 257C 0002 23EC 00E6 move.l  #$223ec, ($e6,A2)
020BF0: 4A6D FC48           tst.w   (-$3b8,A5)
020BF4: 660A                bne     $20c00
020BF6: 257C 0002 2612 00F6 move.l  #$22612, ($f6,A2)
020BFE: 601A                bra     $20c1a
020C00: 0C6D 0001 FC48      cmpi.w  #$1, (-$3b8,A5)
020C06: 660A                bne     $20c12
020C08: 257C 0002 2612 00F6 move.l  #$22612, ($f6,A2)
020C10: 6008                bra     $20c1a
020C12: 257C 0002 2612 00F6 move.l  #$22612, ($f6,A2)
020C1A: 4E75                rts
020C1C: 0812 0000           btst    #$0, (A2)
020C20: 6756                beq     $20c78
020C22: 4A6D FC48           tst.w   (-$3b8,A5)
020C26: 660A                bne     $20c32
020C28: 257C 0002 240C 00E6 move.l  #$2240c, ($e6,A2)
020C30: 601A                bra     $20c4c
020C32: 0C6D 0001 FC48      cmpi.w  #$1, (-$3b8,A5)
020C38: 660A                bne     $20c44
020C3A: 257C 0002 240C 00E6 move.l  #$2240c, ($e6,A2)
020C42: 6008                bra     $20c4c
020C44: 257C 0002 240C 00E6 move.l  #$2240c, ($e6,A2)
020C4C: 4A6D FC48           tst.w   (-$3b8,A5)
020C50: 660A                bne     $20c5c
020C52: 257C 0002 2620 00F6 move.l  #$22620, ($f6,A2)
020C5A: 601A                bra     $20c76
020C5C: 0C6D 0001 FC48      cmpi.w  #$1, (-$3b8,A5)
020C62: 660A                bne     $20c6e
020C64: 257C 0002 2620 00F6 move.l  #$22620, ($f6,A2)
020C6C: 6008                bra     $20c76
020C6E: 257C 0002 2620 00F6 move.l  #$22620, ($f6,A2)
020C76: 4E75                rts
020C78: 4A6D FC48           tst.w   (-$3b8,A5)
020C7C: 660A                bne     $20c88
020C7E: 257C 0002 2414 00E6 move.l  #$22414, ($e6,A2)
020C86: 601A                bra     $20ca2
020C88: 0C6D 0001 FC48      cmpi.w  #$1, (-$3b8,A5)
020C8E: 660A                bne     $20c9a
020C90: 257C 0002 2414 00E6 move.l  #$22414, ($e6,A2)
020C98: 6008                bra     $20ca2
020C9A: 257C 0002 2414 00E6 move.l  #$22414, ($e6,A2)
020CA2: 4A6D FC48           tst.w   (-$3b8,A5)
020CA6: 660A                bne     $20cb2
020CA8: 257C 0002 2622 00F6 move.l  #$22622, ($f6,A2)
020CB0: 601A                bra     $20ccc
020CB2: 0C6D 0001 FC48      cmpi.w  #$1, (-$3b8,A5)
020CB8: 660A                bne     $20cc4
020CBA: 257C 0002 2622 00F6 move.l  #$22622, ($f6,A2)
020CC2: 6008                bra     $20ccc
020CC4: 257C 0002 2622 00F6 move.l  #$22622, ($f6,A2)
020CCC: 4E75                rts
020CCE: 0812 0000           btst    #$0, (A2)
020CD2: 662C                bne     $20d00
020CD4: 4A6D FC48           tst.w   (-$3b8,A5)
020CD8: 660A                bne     $20ce4
020CDA: 257C 0002 242C 00E6 move.l  #$2242c, ($e6,A2)
020CE2: 601A                bra     $20cfe
020CE4: 0C6D 0001 FC48      cmpi.w  #$1, (-$3b8,A5)
020CEA: 660A                bne     $20cf6
020CEC: 257C 0002 242C 00E6 move.l  #$2242c, ($e6,A2)
020CF4: 6008                bra     $20cfe
020CF6: 257C 0002 242C 00E6 move.l  #$2242c, ($e6,A2)
020CFE: 4E75                rts
020D00: 4A6D FC48           tst.w   (-$3b8,A5)
020D04: 660A                bne     $20d10
020D06: 257C 0002 241C 00E6 move.l  #$2241c, ($e6,A2)
020D0E: 601A                bra     $20d2a
020D10: 0C6D 0001 FC48      cmpi.w  #$1, (-$3b8,A5)
020D16: 660A                bne     $20d22
020D18: 257C 0002 241C 00E6 move.l  #$2241c, ($e6,A2)
020D20: 6008                bra     $20d2a
020D22: 257C 0002 241C 00E6 move.l  #$2241c, ($e6,A2)
020D2A: 4E75                rts
020D2C: 0812 0000           btst    #$0, (A2)
020D30: 6600 00CC           bne     $20dfe
020D34: 0C2A 0080 005F      cmpi.b  #-$80, ($5f,A2)
020D3A: 6610                bne     $20d4c
020D3C: 4A2A 00F1           tst.b   ($f1,A2)
020D40: 6A06                bpl     $20d48
020D42: 6000 000E           bra     $20d52

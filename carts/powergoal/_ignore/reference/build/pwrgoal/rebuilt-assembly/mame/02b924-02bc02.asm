02B924: 49ED 39C8           lea     ($39c8,A5), A4
02B928: 4EBA 0006           jsr     ($6,PC) ; ($2b930)
02B92C: 49ED 3A48           lea     ($3a48,A5), A4
02B930: 2B7C 7FFF 7FFF 1B94 move.l  #$7fff7fff, ($1b94,A5)
02B938: 2B7C 7FFF 7FFF 1B98 move.l  #$7fff7fff, ($1b98,A5)
02B940: 266C 004C           movea.l ($4c,A4), A3
02B944: 7E0A                moveq   #$a, D7
02B946: 4CAA 0060 0006      movem.w ($6,A2), D5-D6
02B94C: 082B 0000 0001      btst    #$0, ($1,A3)
02B952: 6700 00F4           beq     $2ba48
02B956: 3005                move.w  D5, D0
02B958: 3206                move.w  D6, D1
02B95A: 906B 0006           sub.w   ($6,A3), D0
02B95E: 926B 0008           sub.w   ($8,A3), D1
02B962: 4EBA 02B8           jsr     ($2b8,PC) ; ($2bc1c)
02B966: 3740 0070           move.w  D0, ($70,A3)
02B96A: 3741 0072           move.w  D1, ($72,A3)
02B96E: 4A13                tst.b   (A3)
02B970: 6B00 00D6           bmi     $2ba48
02B974: 082B 0006 0001      btst    #$6, ($1,A3)
02B97A: 6600 00CC           bne     $2ba48
02B97E: 082B 0005 0001      btst    #$5, ($1,A3)
02B984: 6600 00C2           bne     $2ba48
02B988: 0812 0004           btst    #$4, (A2)
02B98C: 6606                bne     $2b994
02B98E: 0812 0005           btst    #$5, (A2)
02B992: 6708                beq     $2b99c
02B994: B7ED 1B8A           cmpa.l  ($1b8a,A5), A3
02B998: 6700 00AE           beq     $2ba48
02B99C: 3801                move.w  D1, D4
02B99E: B86D 1B94           cmp.w   ($1b94,A5), D4
02B9A2: 642E                bcc     $2b9d2
02B9A4: 3004                move.w  D4, D0
02B9A6: 4CAD 000E 1B94      movem.w ($1b94,A5), D1-D3
02B9AC: 48AD 000F 1B94      movem.w D0-D3, ($1b94,A5)
02B9B2: 302B 0024           move.w  ($24,A3), D0
02B9B6: 4CAC 000E 001C      movem.w ($1c,A4), D1-D3
02B9BC: 48AC 000F 001C      movem.w D0-D3, ($1c,A4)
02B9C2: 200B                move.l  A3, D0
02B9C4: 4CEC 000E 002C      movem.l ($2c,A4), D1-D3
02B9CA: 48EC 000F 002C      movem.l D0-D3, ($2c,A4)
02B9D0: 6076                bra     $2ba48
02B9D2: B86D 1B96           cmp.w   ($1b96,A5), D4
02B9D6: 642E                bcc     $2ba06
02B9D8: 3004                move.w  D4, D0
02B9DA: 4CAD 0006 1B96      movem.w ($1b96,A5), D1-D2
02B9E0: 48AD 0007 1B96      movem.w D0-D2, ($1b96,A5)
02B9E6: 302B 0024           move.w  ($24,A3), D0
02B9EA: 4CAC 0006 001E      movem.w ($1e,A4), D1-D2
02B9F0: 48AC 0007 001E      movem.w D0-D2, ($1e,A4)
02B9F6: 200B                move.l  A3, D0
02B9F8: 4CEC 0006 0030      movem.l ($30,A4), D1-D2
02B9FE: 48EC 0007 0030      movem.l D0-D2, ($30,A4)
02BA04: 6042                bra     $2ba48
02BA06: B86D 1B98           cmp.w   ($1b98,A5), D4
02BA0A: 6428                bcc     $2ba34
02BA0C: 3004                move.w  D4, D0
02BA0E: 322D 1B98           move.w  ($1b98,A5), D1
02BA12: 48AD 0003 1B98      movem.w D0-D1, ($1b98,A5)
02BA18: 302B 0024           move.w  ($24,A3), D0
02BA1C: 322C 0020           move.w  ($20,A4), D1
02BA20: 48AC 0003 0020      movem.w D0-D1, ($20,A4)
02BA26: 200B                move.l  A3, D0
02BA28: 222C 0034           move.l  ($34,A4), D1
02BA2C: 48EC 0003 0034      movem.l D0-D1, ($34,A4)
02BA32: 6014                bra     $2ba48
02BA34: B86D 1B9A           cmp.w   ($1b9a,A5), D4
02BA38: 640E                bcc     $2ba48
02BA3A: 3B44 1B9A           move.w  D4, ($1b9a,A5)
02BA3E: 396B 0024 0022      move.w  ($24,A3), ($22,A4)
02BA44: 294B 0038           move.l  A3, ($38,A4)
02BA48: 47EB 0100           lea     ($100,A3), A3
02BA4C: 51CF FEFE           dbra    D7, $2b94c
02BA50: 2B7C 7FFF 7FFF 1B94 move.l  #$7fff7fff, ($1b94,A5)
02BA58: 2B7C 7FFF 7FFF 1B98 move.l  #$7fff7fff, ($1b98,A5)
02BA60: 266C 004C           movea.l ($4c,A4), A3
02BA64: 7E0A                moveq   #$a, D7
02BA66: 4A6D 1B88           tst.w   ($1b88,A5)
02BA6A: 6A1C                bpl     $2ba88
02BA6C: 4CAA 0060 0070      movem.w ($70,A2), D5-D6
02BA72: 4A12                tst.b   (A2)
02BA74: 6A10                bpl     $2ba86
02BA76: 4A6A 0022           tst.w   ($22,A2)
02BA7A: 660A                bne     $2ba86
02BA7C: 206D 1B8A           movea.l ($1b8a,A5), A0
02BA80: 4CA8 0060 0006      movem.w ($6,A0), D5-D6
02BA86: 6024                bra     $2baac
02BA88: 4CAD 0060 1B84      movem.w ($1b84,A5), D5-D6
02BA8E: 0C6A 0010 0022      cmpi.w  #$10, ($22,A2)
02BA94: 6316                bls     $2baac
02BA96: 4A2A 0082           tst.b   ($82,A2)
02BA9A: 6610                bne     $2baac
02BA9C: 302A 0020           move.w  ($20,A2), D0
02BAA0: 323C 0100           move.w  #$100, D1
02BAA4: 4EB8 2062           jsr     $2062.w
02BAA8: 9A40                sub.w   D0, D5
02BAAA: 9C41                sub.w   D1, D6
02BAAC: 0C45 1C20           cmpi.w  #$1c20, D5
02BAB0: 6F04                ble     $2bab6
02BAB2: 3A3C 1C20           move.w  #$1c20, D5
02BAB6: 0C45 E3E0           cmpi.w  #-$1c20, D5
02BABA: 6C04                bge     $2bac0
02BABC: 3A3C E3E0           move.w  #$e3e0, D5
02BAC0: 0C46 0260           cmpi.w  #$260, D6
02BAC4: 6C04                bge     $2baca
02BAC6: 3C3C 0260           move.w  #$260, D6
02BACA: 0C46 1DA0           cmpi.w  #$1da0, D6
02BACE: 6F04                ble     $2bad4
02BAD0: 3C3C 1DA0           move.w  #$1da0, D6
02BAD4: 08AB 0002 0001      bclr    #$2, ($1,A3)
02BADA: 082B 0000 0001      btst    #$0, ($1,A3)
02BAE0: 6700 00F4           beq     $2bbd6
02BAE4: 3005                move.w  D5, D0
02BAE6: 3206                move.w  D6, D1
02BAE8: 906B 0006           sub.w   ($6,A3), D0
02BAEC: 926B 0008           sub.w   ($8,A3), D1
02BAF0: 4EBA 012A           jsr     ($12a,PC) ; ($2bc1c)
02BAF4: 3740 0074           move.w  D0, ($74,A3)
02BAF8: 3741 0076           move.w  D1, ($76,A3)
02BAFC: 4A13                tst.b   (A3)
02BAFE: 6B00 00D6           bmi     $2bbd6
02BB02: 082B 0006 0001      btst    #$6, ($1,A3)
02BB08: 6600 00CC           bne     $2bbd6
02BB0C: 082B 0005 0001      btst    #$5, ($1,A3)
02BB12: 6600 00C2           bne     $2bbd6
02BB16: 0812 0004           btst    #$4, (A2)
02BB1A: 6606                bne     $2bb22
02BB1C: 0812 0005           btst    #$5, (A2)
02BB20: 6708                beq     $2bb2a
02BB22: B7ED 1B8A           cmpa.l  ($1b8a,A5), A3
02BB26: 6700 00AE           beq     $2bbd6
02BB2A: 3801                move.w  D1, D4
02BB2C: B86D 1B94           cmp.w   ($1b94,A5), D4
02BB30: 642E                bcc     $2bb60
02BB32: 3004                move.w  D4, D0
02BB34: 4CAD 000E 1B94      movem.w ($1b94,A5), D1-D3
02BB3A: 48AD 000F 1B94      movem.w D0-D3, ($1b94,A5)
02BB40: 302B 0024           move.w  ($24,A3), D0
02BB44: 4CAC 000E 0024      movem.w ($24,A4), D1-D3
02BB4A: 48AC 000F 0024      movem.w D0-D3, ($24,A4)
02BB50: 200B                move.l  A3, D0
02BB52: 4CEC 000E 003C      movem.l ($3c,A4), D1-D3
02BB58: 48EC 000F 003C      movem.l D0-D3, ($3c,A4)
02BB5E: 6076                bra     $2bbd6
02BB60: B86D 1B96           cmp.w   ($1b96,A5), D4
02BB64: 642E                bcc     $2bb94
02BB66: 3004                move.w  D4, D0
02BB68: 4CAD 0006 1B96      movem.w ($1b96,A5), D1-D2
02BB6E: 48AD 0007 1B96      movem.w D0-D2, ($1b96,A5)
02BB74: 302B 0024           move.w  ($24,A3), D0
02BB78: 4CAC 0006 0026      movem.w ($26,A4), D1-D2
02BB7E: 48AC 0007 0026      movem.w D0-D2, ($26,A4)
02BB84: 200B                move.l  A3, D0
02BB86: 4CEC 0006 0040      movem.l ($40,A4), D1-D2
02BB8C: 48EC 0007 0040      movem.l D0-D2, ($40,A4)
02BB92: 6042                bra     $2bbd6
02BB94: B86D 1B98           cmp.w   ($1b98,A5), D4
02BB98: 6428                bcc     $2bbc2
02BB9A: 3004                move.w  D4, D0
02BB9C: 322D 1B98           move.w  ($1b98,A5), D1
02BBA0: 48AD 0003 1B98      movem.w D0-D1, ($1b98,A5)
02BBA6: 302B 0024           move.w  ($24,A3), D0
02BBAA: 322C 0028           move.w  ($28,A4), D1
02BBAE: 48AC 0003 0028      movem.w D0-D1, ($28,A4)
02BBB4: 200B                move.l  A3, D0
02BBB6: 222C 0044           move.l  ($44,A4), D1
02BBBA: 48EC 0003 0044      movem.l D0-D1, ($44,A4)
02BBC0: 6014                bra     $2bbd6
02BBC2: B86D 1B9A           cmp.w   ($1b9a,A5), D4
02BBC6: 640E                bcc     $2bbd6
02BBC8: 3B44 1B9A           move.w  D4, ($1b9a,A5)
02BBCC: 396B 0024 002A      move.w  ($24,A3), ($2a,A4)
02BBD2: 294B 0048           move.l  A3, ($48,A4)
02BBD6: 47EB 0100           lea     ($100,A3), A3
02BBDA: 51CF FEF8           dbra    D7, $2bad4
02BBDE: 4A12                tst.b   (A2)
02BBE0: 6B1E                bmi     $2bc00
02BBE2: 266C 003C           movea.l ($3c,A4), A3
02BBE6: 322B 0076           move.w  ($76,A3), D1
02BBEA: 4A6D 1B88           tst.w   ($1b88,A5)
02BBEE: 6B04                bmi     $2bbf4
02BBF0: 322B 0072           move.w  ($72,A3), D1
02BBF4: 0C41 0300           cmpi.w  #$300, D1
02BBF8: 6206                bhi     $2bc00
02BBFA: 08EB 0002 0001      bset    #$2, ($1,A3)
02BC00: 4E75                rts

022B32: 4A40           tst.w   D0
022B34: 6A02           bpl     $22b38
022B36: 4440           neg.w   D0
022B38: 0C6D 000A 1B9C cmpi.w  #$a, ($1b9c,A5)
022B3E: 6C02           bge     $22b42
022B40: 6032           bra     $22b74
022B42: 48E7 8080      movem.l D0/A0, -(A7)
022B46: 4EBA CF50      jsr     (-$30b0,PC) ; ($1fa98)
022B4A: 4CDF 0101      movem.l (A7)+, D0/A0
022B4E: 6B02           bmi     $22b52
022B50: 6022           bra     $22b74
022B52: 0C40 1700      cmpi.w  #$1700, D0
022B56: 6516           bcs     $22b6e
022B58: 0C40 1C00      cmpi.w  #$1c00, D0
022B5C: 6210           bhi     $22b6e
022B5E: 0C41 0700      cmpi.w  #$700, D1
022B62: 6D0A           blt     $22b6e
022B64: 0C41 1900      cmpi.w  #$1900, D1
022B68: 6E04           bgt     $22b6e
022B6A: 7000           moveq   #$0, D0
022B6C: 4E75           rts
022B6E: 7000           moveq   #$0, D0
022B70: 5340           subq.w  #1, D0
022B72: 4E75           rts
022B74: 082D 0006 F7B5 btst    #$6, (-$84b,A5)
022B7A: 6702           beq     $22b7e
022B7C: 601C           bra     $22b9a
022B7E: 0C40 1800      cmpi.w  #$1800, D0
022B82: 65EA           bcs     $22b6e
022B84: 0C40 1C00      cmpi.w  #$1c00, D0
022B88: 62E4           bhi     $22b6e
022B8A: 0C41 0700      cmpi.w  #$700, D1
022B8E: 6DDE           blt     $22b6e
022B90: 0C41 1900      cmpi.w  #$1900, D1
022B94: 6ED8           bgt     $22b6e
022B96: 7000           moveq   #$0, D0
022B98: 4E75           rts
022B9A: 0C40 1700      cmpi.w  #$1700, D0
022B9E: 65CE           bcs     $22b6e
022BA0: 0C40 1C00      cmpi.w  #$1c00, D0
022BA4: 62C8           bhi     $22b6e
022BA6: 0C41 0700      cmpi.w  #$700, D1
022BAA: 6DC2           blt     $22b6e
022BAC: 0C41 1900      cmpi.w  #$1900, D1
022BB0: 6EBC           bgt     $22b6e
022BB2: 7000           moveq   #$0, D0
022BB4: 4E75           rts

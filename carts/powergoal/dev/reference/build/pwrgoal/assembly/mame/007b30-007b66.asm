007B30: 0C6D 001E 0158 cmpi.w  #$1e, ($158,A5)
007B36: 6E2C           bgt     $7b64
007B38: 4A6D 0090      tst.w   ($90,A5)
007B3C: 6626           bne     $7b64
007B3E: 4A6D FC2A      tst.w   (-$3d6,A5)
007B42: 6720           beq     $7b64
007B44: 532A 003A      subq.b  #1, ($3a,A2)
007B48: 621A           bhi     $7b64
007B4A: 157C 00B4 003A move.b  #$b4, ($3a,A2)
007B50: 4EB8 1FBE      jsr     $1fbe.w
007B54: 0200 0003      andi.b  #$3, D0
007B58: 660A           bne     $7b64
007B5A: 4EBA FF8A      jsr     (-$76,PC) ; ($7ae6)
007B5E: 4CAA 000C 0006 movem.w ($6,A2), D2-D3
007B64: 4E75           rts

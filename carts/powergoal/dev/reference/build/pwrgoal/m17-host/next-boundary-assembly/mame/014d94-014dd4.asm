014D94: 4A6A 005C      tst.w   ($5c,A2)
014D98: 6708           beq     $14da2
014D9A: 0C6A 0080 005C cmpi.w  #$80, ($5c,A2)
014DA0: 661E           bne     $14dc0
014DA2: 0C6A 0100 0080 cmpi.w  #$100, ($80,A2)
014DA8: 6E4C           bgt     $14df6
014DAA: 4EB9 0000 1FBE jsr     $1fbe.l
014DB0: 302D E860      move.w  (-$17a0,A5), D0
014DB4: 0240 0001      andi.w  #$1, D0
014DB8: 6700 1388      beq     $16142
014DBC: 6000 131E      bra     $160dc
014DC0: 0C6A 0040 005C cmpi.w  #$40, ($5c,A2)
014DC6: 6700 155E      beq     $16326
014DCA: 0C6A 00C0 005C cmpi.w  #$c0, ($5c,A2)
014DD0: 6700 155A      beq     $1632c

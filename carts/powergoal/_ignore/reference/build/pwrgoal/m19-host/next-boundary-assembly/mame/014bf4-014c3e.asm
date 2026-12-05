014BF4: 4A6D 0126      tst.w   ($126,A5)
014BF8: 6706           beq     $14c00
014BFA: 6100 04AC      bsr     $150a8
014BFE: 60F0           bra     $14bf0
014C00: 4A2A 0001      tst.b   ($1,A2)
014C04: 6A0C           bpl     $14c12
014C06: 4A6D 0090      tst.w   ($90,A5)
014C0A: 6606           bne     $14c12
014C0C: 6100 000A      bsr     $14c18
014C10: 60DE           bra     $14bf0
014C12: 4EF9 0002 F758 jmp     $2f758.l
014C18: 082A 0006 0001 btst    #$6, ($1,A2)
014C1E: 6724           beq     $14c44
014C20: 4A2A 0061      tst.b   ($61,A2)
014C24: 671E           beq     $14c44
014C26: 7000           moveq   #$0, D0
014C28: 102A 0061      move.b  ($61,A2), D0
014C2C: 426A 0060      clr.w   ($60,A2)
014C30: 5340           subq.w  #1, D0
014C32: 303B 020A      move.w  ($a,PC,D0.w*2), D0
014C36: 4E71           nop
014C38: 4E71           nop
014C3A: 4EFB 0002      jmp     ($2,PC,D0.w)

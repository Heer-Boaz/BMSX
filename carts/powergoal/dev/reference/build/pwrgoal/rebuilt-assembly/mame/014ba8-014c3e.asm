014BA8: 2E4E                movea.l A6, A7
014BAA: 257C FFFF FFFF 0028 move.l  #$ffffffff, ($28,A2)
014BB2: 357C 0200 00B0      move.w  #$200, ($b0,A2)
014BB8: 426A 0088           clr.w   ($88,A2)
014BBC: 426A 0090           clr.w   ($90,A2)
014BC0: 426A 0094           clr.w   ($94,A2)
014BC4: 426A 0004           clr.w   ($4,A2)
014BC8: 302A 003C           move.w  ($3c,A2), D0
014BCC: 0800 0000           btst    #$0, D0
014BD0: 6608                bne     $14bda
014BD2: 426A 003E           clr.w   ($3e,A2)
014BD6: 4A40                tst.w   D0
014BD8: 6704                beq     $14bde
014BDA: 6100 1CFA           bsr     $168d6
014BDE: 487A 1CF6           pea     ($1cf6,PC) ; ($168d6)
014BE2: 4EB8 0B7E           jsr     $b7e.w
014BE6: 584F                addq.w  #4, A7
014BE8: 0212 001F           andi.b  #$1f, (A2)
014BEC: 426A 0060           clr.w   ($60,A2)
014BF0: 426A 000A           clr.w   ($a,A2)
014BF4: 4A6D 0126           tst.w   ($126,A5)
014BF8: 6706                beq     $14c00
014BFA: 6100 04AC           bsr     $150a8
014BFE: 60F0                bra     $14bf0
014C00: 4A2A 0001           tst.b   ($1,A2)
014C04: 6A0C                bpl     $14c12
014C06: 4A6D 0090           tst.w   ($90,A5)
014C0A: 6606                bne     $14c12
014C0C: 6100 000A           bsr     $14c18
014C10: 60DE                bra     $14bf0
014C12: 4EF9 0002 F758      jmp     $2f758.l
014C18: 082A 0006 0001      btst    #$6, ($1,A2)
014C1E: 6724                beq     $14c44
014C20: 4A2A 0061           tst.b   ($61,A2)
014C24: 671E                beq     $14c44
014C26: 7000                moveq   #$0, D0
014C28: 102A 0061           move.b  ($61,A2), D0
014C2C: 426A 0060           clr.w   ($60,A2)
014C30: 5340                subq.w  #1, D0
014C32: 303B 020A           move.w  ($a,PC,D0.w*2), D0
014C36: 4E71                nop
014C38: 4E71                nop
014C3A: 4EFB 0002           jmp     ($2,PC,D0.w)

02A410: 526A 003C      addq.w  #1, ($3c,A2)
02A414: 0C6A 4000 003C cmpi.w  #$4000, ($3c,A2)
02A41A: 6506           bcs     $2a422
02A41C: 357C 4000 003C move.w  #$4000, ($3c,A2)
02A422: 4A6A 003E      tst.w   ($3e,A2)
02A426: 6B04           bmi     $2a42c
02A428: 536A 003E      subq.w  #1, ($3e,A2)
02A42C: 4A12           tst.b   (A2)
02A42E: 6B0E           bmi     $2a43e
02A430: 0812 0005      btst    #$5, (A2)
02A434: 6618           bne     $2a44e
02A436: 0812 0004      btst    #$4, (A2)
02A43A: 662A           bne     $2a466
02A43C: 6034           bra     $2a472
02A43E: 0812 0003      btst    #$3, (A2)
02A442: 6600 00A8      bne     $2a4ec
02A446: 4EB9 0002 AE20 jsr     $2ae20.l
02A44C: 6024           bra     $2a472
02A44E: 4A6D 1B88      tst.w   ($1b88,A5)
02A452: 6B0C           bmi     $2a460
02A454: 536D 1B88      subq.w  #1, ($1b88,A5)
02A458: 6A18           bpl     $2a472
02A45A: 426D 1B88      clr.w   ($1b88,A5)
02A45E: 6012           bra     $2a472
02A460: 0892 0005      bclr    #$5, (A2)
02A464: 600C           bra     $2a472
02A466: 0C6A 0020 0022 cmpi.w  #$20, ($22,A2)
02A46C: 6404           bcc     $2a472
02A46E: 0892 0004      bclr    #$4, (A2)
02A472: 4EB9 0002 ACE4 jsr     $2ace4.l

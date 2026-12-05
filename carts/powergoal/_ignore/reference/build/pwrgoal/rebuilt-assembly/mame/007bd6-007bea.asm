007BD6: 4EBA 0030      jsr     ($30,PC) ; ($7c08)
007BDA: 3200           move.w  D0, D1
007BDC: 7000           moveq   #$0, D0
007BDE: 3001           move.w  D1, D0
007BE0: 48AA 000C 0028 movem.w D2-D3, ($28,A2)
007BE6: 4EF8 31A0      jmp     $31a0.w

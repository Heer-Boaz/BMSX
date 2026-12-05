032F42: 162A 0029      move.b  ($29,A2), D3
032F46: 0243 000F      andi.w  #$f, D3
032F4A: 363B 3320 0096 move.w  ($96,PC,D3.w*2), D3
032F50: 6B1A           bmi     $32f6c
032F52: 9600           sub.b   D0, D3
032F54: 0C03 0001      cmpi.b  #$1, D3
032F58: 6512           bcs     $32f6c
032F5A: 0C03 007F      cmpi.b  #$7f, D3
032F5E: 6312           bls     $32f72
032F60: 0C03 0081      cmpi.b  #-$7f, D3
032F64: 6506           bcs     $32f6c
032F66: 0C03 00FF      cmpi.b  #-$1, D3
032F6A: 6316           bls     $32f82
032F6C: 4EF9 0002 B0E2 jmp     $2b0e2.l
032F72: 3F3C 0068      move.w  #$68, -(A7)
032F76: 4EB8 1886      jsr     $1886.w
032F7A: 548F           addq.l  #2, A7
032F7C: 4EF9 0002 B0DA jmp     $2b0da.l
032F82: 3F3C 0068      move.w  #$68, -(A7)
032F86: 4EB8 1886      jsr     $1886.w
032F8A: 548F           addq.l  #2, A7
032F8C: 4EF9 0002 B0D2 jmp     $2b0d2.l
032F92: 162A 0029      move.b  ($29,A2), D3
032F96: 0243 000F      andi.w  #$f, D3
032F9A: 363B 3320 0046 move.w  ($46,PC,D3.w*2), D3
032FA0: 6B1A           bmi     $32fbc
032FA2: 9600           sub.b   D0, D3
032FA4: 0C03 0001      cmpi.b  #$1, D3
032FA8: 6512           bcs     $32fbc
032FAA: 0C03 007F      cmpi.b  #$7f, D3
032FAE: 6312           bls     $32fc2
032FB0: 0C03 0081      cmpi.b  #-$7f, D3
032FB4: 6506           bcs     $32fbc
032FB6: 0C03 00FF      cmpi.b  #-$1, D3
032FBA: 6316           bls     $32fd2
032FBC: 4EF9 0002 AFA6 jmp     $2afa6.l
032FC2: 3F3C 0069      move.w  #$69, -(A7)
032FC6: 4EB8 1886      jsr     $1886.w
032FCA: 548F           addq.l  #2, A7
032FCC: 4EF9 0002 AF9E jmp     $2af9e.l
032FD2: 3F3C 0069      move.w  #$69, -(A7)
032FD6: 4EB8 1886      jsr     $1886.w
032FDA: 548F           addq.l  #2, A7
032FDC: 4EF9 0002 AF96 jmp     $2af96.l

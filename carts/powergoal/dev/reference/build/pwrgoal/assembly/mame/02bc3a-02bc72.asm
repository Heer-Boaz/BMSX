02BC3A: 7600           moveq   #$0, D3
02BC3C: 4A40           tst.w   D0
02BC3E: 6A04           bpl     $2bc44
02BC40: 4440           neg.w   D0
02BC42: 7602           moveq   #$2, D3
02BC44: 4A41           tst.w   D1
02BC46: 6A04           bpl     $2bc4c
02BC48: 4441           neg.w   D1
02BC4A: 5243           addq.w  #1, D3
02BC4C: B240           cmp.w   D0, D1
02BC4E: 6304           bls     $2bc54
02BC50: C141           exg     D0, D1
02BC52: 5843           addq.w  #4, D3
02BC54: 3401           move.w  D1, D2
02BC56: 3200           move.w  D0, D1
02BC58: 6710           beq     $2bc6a
02BC5A: 48C2           ext.l   D2
02BC5C: E18A           lsl.l   #8, D2
02BC5E: D482           add.l   D2, D2
02BC60: 84C0           divu.w  D0, D2
02BC62: 7000           moveq   #$0, D0
02BC64: 103B 2120 005C move.b  ($5c,PC,D2.w), D0
02BC6A: 3400           move.w  D0, D2
02BC6C: 4EFB 3521 0004 jmp     ([$4,PC,D3.w*4])

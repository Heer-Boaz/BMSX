0328B4: 4A2D 3B48      tst.b   ($3b48,A5)
0328B8: 6B00 F336      bmi     $31bf0
0328BC: 0C6D 0180 3B52 cmpi.w  #$180, ($3b52,A5)
0328C2: 6E00 F32C      bgt     $31bf0
0328C6: 302A 0070      move.w  ($70,A2), D0
0328CA: 902A 005F      sub.b   ($5f,A2), D0
0328CE: 0600 0008      addi.b  #$8, D0
0328D2: E808           lsr.b   #4, D0
0328D4: 303B 0320 0010 move.w  ($10,PC,D0.w*2), D0
0328DA: B06A 0072      cmp.w   ($72,A2), D0
0328DE: 6400 F2F6      bcc     $31bd6
0328E2: 6000 F30C      bra     $31bf0

02FE7A: 7000           moveq   #$0, D0
02FE7C: 4E75           rts
02FE7E: 70FF           moveq   #-$1, D0
02FE80: 4E75           rts
02FE82: 4A2B 0017      tst.b   ($17,A3)
02FE86: 6608           bne     $2fe90
02FE88: 4CAD 0003 3BCC movem.w ($3bcc,A5), D0-D1
02FE8E: 6006           bra     $2fe96
02FE90: 4CAD 0003 3BD0 movem.w ($3bd0,A5), D0-D1
02FE96: 0600 0008      addi.b  #$8, D0
02FE9A: E848           lsr.w   #4, D0
02FE9C: B27B 0320 0010 cmp.w   ($10,PC,D0.w*2), D1
02FEA2: 6200 0006      bhi     $2feaa
02FEA6: 70FF           moveq   #-$1, D0
02FEA8: 4E75           rts
02FEAA: 7000           moveq   #$0, D0
02FEAC: 4E75           rts

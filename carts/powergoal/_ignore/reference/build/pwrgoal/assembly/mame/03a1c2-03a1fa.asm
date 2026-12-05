03A1C2: 082D 0003 F7B5 btst    #$3, (-$84b,A5)
03A1C8: 672A           beq     $3a1f4
03A1CA: 4A2D 011D      tst.b   ($11d,A5)
03A1CE: 6A24           bpl     $3a1f4
03A1D0: 50ED 1FE9      st      ($1fe9,A5)
03A1D4: 51ED 1FEA      sf      ($1fea,A5)
03A1D8: 51ED 1FEB      sf      ($1feb,A5)
03A1DC: 426D 1FEC      clr.w   ($1fec,A5)
03A1E0: 41F9 0062 A200 lea     $62a200.l, A0
03A1E6: D0ED 810C      adda.w  (-$7ef4,A5), A0
03A1EA: 223C 0000 01C0 move.l  #$1c0, D1
03A1F0: 4EF8 1F8A      jmp     $1f8a.w
03A1F4: 4E75           rts
03A1F6: 51ED 1FE9      sf      ($1fe9,A5)

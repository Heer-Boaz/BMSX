0419E6: 0812 0001      btst    #$1, (A2)
0419EA: 6600 FF56      bne     $41942
0419EE: 3032 0161 0066 move.w  ([$66,A2]), D0
0419F4: 0C40 002B      cmpi.w  #$2b, D0
0419F8: 6F08           ble     $41a02
0419FA: 43FA FFD6      lea     (-$2a,PC) ; ($419d2), A1
0419FE: 6000 FEAA      bra     $418aa
041A02: 0C40 0019      cmpi.w  #$19, D0
041A06: 6606           bne     $41a0e
041A08: 43ED 220A      lea     ($220a,A5), A1
041A0C: 6008           bra     $41a16
041A0E: 43FB 0320 FF6C lea     (-$94,PC,D0.w*2), A1
041A14: D2D1           adda.w  (A1), A1
041A16: 302A 0024      move.w  ($24,A2), D0
041A1A: 43F1 0200      lea     (A1,D0.w*2), A1
041A1E: D2D1           adda.w  (A1), A1
041A20: 6000 FF38      bra     $4195a

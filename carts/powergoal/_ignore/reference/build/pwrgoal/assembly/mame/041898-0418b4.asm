041898: 0C40 002B      cmpi.w  #$2b, D0
04189C: 6F06           ble     $418a4
04189E: 43FA 0132      lea     ($132,PC) ; ($419d2), A1
0418A2: 6006           bra     $418aa
0418A4: 43FB 0520 FF46 lea     (-$ba,PC,D0.w*4), A1
0418AA: 1C19           move.b  (A1)+, D6
0418AC: 6704           beq     $418b2
0418AE: 3106           move.w  D6, -(A0)
0418B0: 60F8           bra     $418aa
0418B2: 4E75           rts

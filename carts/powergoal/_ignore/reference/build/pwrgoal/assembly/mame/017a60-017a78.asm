017A60: 322D FC48      move.w  (-$3b8,A5), D1
017A64: 670C           beq     $17a72
017A66: 0C80 0002 0000 cmpi.l  #$20000, D0
017A6C: 6404           bcc     $17a72
017A6E: D080           add.l   D0, D0
017A70: 7203           moveq   #$3, D1
017A72: 3233 1200      move.w  (A3,D1.w*2), D1
017A76: DA41           add.w   D1, D5

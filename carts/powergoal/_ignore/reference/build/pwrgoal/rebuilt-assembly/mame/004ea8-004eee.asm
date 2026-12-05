004EA8: 48A7 C000      movem.w D0-D1, -(A7)
004EAC: 4EBA FF20      jsr     (-$e0,PC) ; ($4dce)
004EB0: 3F00           move.w  D0, -(A7)
004EB2: 082D 0002 FC94 btst    #$2, (-$36c,A5)
004EB8: 660C           bne     $4ec6
004EBA: 4EB8 200E      jsr     $200e.w
004EBE: 7200           moveq   #$0, D1
004EC0: 322F 0002      move.w  ($2,A7), D1
004EC4: 600A           bra     $4ed0
004EC6: 4EB8 200A      jsr     $200a.w
004ECA: 7200           moveq   #$0, D1
004ECC: 322F 0004      move.w  ($4,A7), D1
004ED0: 4A40           tst.w   D0
004ED2: 6712           beq     $4ee6
004ED4: 4841           swap    D1
004ED6: E281           asr.l   #1, D1
004ED8: 83C0           divs.w  D0, D1
004EDA: 6804           bvc     $4ee0
004EDC: 323C 7FFF      move.w  #$7fff, D1
004EE0: 301F           move.w  (A7)+, D0
004EE2: 588F           addq.l  #4, A7
004EE4: 4E75           rts
004EE6: 301F           move.w  (A7)+, D0
004EE8: 7200           moveq   #$0, D1
004EEA: 588F           addq.l  #4, A7
004EEC: 4E75           rts

004DCE: 422D FC94      clr.b   (-$36c,A5)
004DD2: 4A40           tst.w   D0
004DD4: 6A08           bpl     $4dde
004DD6: 4440           neg.w   D0
004DD8: 08ED 0004 FC94 bset    #$4, (-$36c,A5)
004DDE: 4A41           tst.w   D1
004DE0: 6A08           bpl     $4dea
004DE2: 4441           neg.w   D1
004DE4: 08ED 0003 FC94 bset    #$3, (-$36c,A5)
004DEA: B240           cmp.w   D0, D1
004DEC: 6308           bls     $4df6
004DEE: C141           exg     D0, D1
004DF0: 08ED 0002 FC94 bset    #$2, (-$36c,A5)
004DF6: 4A40           tst.w   D0
004DF8: 672C           beq     $4e26
004DFA: 0C40 0010      cmpi.w  #$10, D0
004DFE: 6208           bhi     $4e08
004E00: D040           add.w   D0, D0
004E02: D040           add.w   D0, D0
004E04: D241           add.w   D1, D1
004E06: D241           add.w   D1, D1
004E08: 48C1           ext.l   D1
004E0A: ED89           lsl.l   #6, D1
004E0C: 82C0           divu.w  D0, D1
004E0E: 6914           bvs     $4e24
004E10: 7000           moveq   #$0, D0
004E12: 103B 1052      move.b  ($52,PC,D1.w), D0
004E16: 7200           moveq   #$0, D1
004E18: 122D FC94      move.b  (-$36c,A5), D1
004E1C: 4EFB 1121 0028 jmp     ([$28,PC,D1.w])

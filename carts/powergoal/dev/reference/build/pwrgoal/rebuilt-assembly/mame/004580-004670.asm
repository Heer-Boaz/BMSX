004580: 3043           movea.w D3, A0
004582: 302D 8144      move.w  (-$7ebc,A5), D0
004586: 906D FC4C      sub.w   (-$3b4,A5), D0
00458A: E948           lsl.w   #4, D0
00458C: 9440           sub.w   D0, D2
00458E: 302D 813C      move.w  (-$7ec4,A5), D0
004592: 906D FC4E      sub.w   (-$3b2,A5), D0
004596: 0640 0010      addi.w  #$10, D0
00459A: E948           lsl.w   #4, D0
00459C: 9640           sub.w   D0, D3
00459E: 302D FC20      move.w  (-$3e0,A5), D0
0045A2: C1C3           muls.w  D3, D0
0045A4: C7ED FC24      muls.w  (-$3dc,A5), D3
0045A8: 4843           swap    D3
0045AA: E643           asr.w   #3, D3
0045AC: D66D FC2C      add.w   (-$3d4,A5), D3
0045B0: 6F40           ble     $45f2
0045B2: 48C3           ext.l   D3
0045B4: 4C43 0800      divs.l  D3, D0; (2+)
0045B8: E880           asr.l   #4, D0
0045BA: 3600           move.w  D0, D3
0045BC: 6B0A           bmi     $45c8
0045BE: 4A80           tst.l   D0
0045C0: 6B30           bmi     $45f2
0045C2: 0C40 00E0      cmpi.w  #$e0, D0
0045C6: 650A           bcs     $45d2
0045C8: C1ED FC28      muls.w  (-$3d8,A5), D0
0045CC: D0AD F820      add.l   (-$7e0,A5), D0
0045D0: 6006           bra     $45d8
0045D2: 2035 0520 F820 move.l  (-$7e0,A5,D0.w*4), D0
0045D8: 48C2           ext.l   D2
0045DA: 4C00 2802      muls.l  D0, D2; (2+)
0045DE: 690A           bvs     $45ea
0045E0: E882           asr.l   #4, D2
0045E2: 4842           swap    D2
0045E4: 0643 0010      addi.w  #$10, D3
0045E8: 4E75           rts
0045EA: 363C 0100      move.w  #$100, D3
0045EE: 7000           moveq   #$0, D0
0045F0: 4E75           rts
0045F2: 363C FF00      move.w  #$ff00, D3
0045F6: 7000           moveq   #$0, D0
0045F8: 4E75           rts
0045FA: 4A44           tst.w   D4
0045FC: 6782           beq     $4580
0045FE: 3043           movea.w D3, A0
004600: 302D 8144      move.w  (-$7ebc,A5), D0
004604: 906D FC4C      sub.w   (-$3b4,A5), D0
004608: E948           lsl.w   #4, D0
00460A: 9440           sub.w   D0, D2
00460C: 302D 813C      move.w  (-$7ec4,A5), D0
004610: 906D FC4E      sub.w   (-$3b2,A5), D0
004614: 0640 0010      addi.w  #$10, D0
004618: E948           lsl.w   #4, D0
00461A: 9640           sub.w   D0, D3
00461C: 302D FC24      move.w  (-$3dc,A5), D0
004620: C0C4           mulu.w  D4, D0
004622: 322D FC26      move.w  (-$3da,A5), D1
004626: C3C3           muls.w  D3, D1
004628: D081           add.l   D1, D0
00462A: E680           asr.l   #3, D0
00462C: 4840           swap    D0
00462E: C1ED FC2E      muls.w  (-$3d2,A5), D0
004632: 322D FC24      move.w  (-$3dc,A5), D1
004636: C3C3           muls.w  D3, D1
004638: E681           asr.l   #3, D1
00463A: 4841           swap    D1
00463C: D26D FC2C      add.w   (-$3d4,A5), D1
004640: 6FB0           ble     $45f2
004642: 48C1           ext.l   D1
004644: 4C41 0800      divs.l  D1, D0; (2+)
004648: 3600           move.w  D0, D3
00464A: 202D FC2E      move.l  (-$3d2,A5), D0
00464E: 4C41 0000      divu.l  D1, D0; (2+)
004652: 48C2           ext.l   D2
004654: 4C00 2802      muls.l  D0, D2; (2+)
004658: 6990           bvs     $45ea
00465A: E882           asr.l   #4, D2
00465C: 4842           swap    D2
00465E: 0643 0010      addi.w  #$10, D3
004662: 322D FC26      move.w  (-$3da,A5), D1
004666: E049           lsr.w   #8, D1
004668: C2C4           mulu.w  D4, D1
00466A: E489           lsr.l   #2, D1
00466C: D081           add.l   D1, D0
00466E: 4E75           rts

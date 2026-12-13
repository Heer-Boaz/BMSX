0228E2: 202A 00E6      move.l  ($e6,A2), D0
0228E6: 0280 00FF FFFF andi.l  #$ffffff, D0
0228EC: 2040           movea.l D0, A0
0228EE: 302A 0058      move.w  ($58,A2), D0
0228F2: 6A02           bpl     $228f6
0228F4: 7000           moveq   #$0, D0
0228F6: 342A 004C      move.w  ($4c,A2), D2
0228FA: 362A 004E      move.w  ($4e,A2), D3
0228FE: 0642 00E0      addi.w  #$e0, D2
022902: 0C42 01C0      cmpi.w  #$1c0, D2
022906: 6440           bcc     $22948
022908: 0643 0070      addi.w  #$70, D3
02290C: 0C43 0170      cmpi.w  #$170, D3
022910: 6436           bcc     $22948
022912: 3030 0402      move.w  ($2,A0,D0.w*4), D0
022916: D06A 00EC      add.w   ($ec,A2), D0
02291A: 4840           swap    D0
02291C: 302A 0020      move.w  ($20,A2), D0
022920: 0C6A 000A 000A cmpi.w  #$a, ($a,A2)
022926: 6D10           blt     $22938
022928: 0812 0000      btst    #$0, (A2)
02292C: 6706           beq     $22934
02292E: 303C 0032      move.w  #$32, D0
022932: 6004           bra     $22938
022934: 303C 0031      move.w  #$31, D0
022938: 4840           swap    D0
02293A: 4CAA 001C 004C movem.w ($4c,A2), D2-D4
022940: 306A 0052      movea.w ($52,A2), A0
022944: 4EB8 31A0      jsr     $31a0.w
022948: 536A 005A      subq.w  #1, ($5a,A2)
02294C: 6502           bcs     $22950
02294E: 4E75           rts
022950: 526A 0058      addq.w  #1, ($58,A2)
022954: 202A 00E6      move.l  ($e6,A2), D0
022958: 0280 00FF FFFF andi.l  #$ffffff, D0
02295E: 2040           movea.l D0, A0
022960: 302A 0058      move.w  ($58,A2), D0
022964: 3030 0402      move.w  ($2,A0,D0.w*4), D0
022968: 6720           beq     $2298a
02296A: 5240           addq.w  #1, D0
02296C: 5340           subq.w  #1, D0
02296E: 640E           bcc     $2297e
022970: 426A 0058      clr.w   ($58,A2)
022974: 3028 0002      move.w  ($2,A0), D0
022978: 3550 005A      move.w  (A0), ($5a,A2)
02297C: 4E75           rts
02297E: 302A 0058      move.w  ($58,A2), D0
022982: 3570 0400 005A move.w  (A0,D0.w*4), ($5a,A2)
022988: 4E75           rts
02298A: 426A 005A      clr.w   ($5a,A2)
02298E: 357C FFFF 0058 move.w  #$ffff, ($58,A2)
022994: 4E75           rts
022996: 202A 00E6      move.l  ($e6,A2), D0
02299A: 0280 00FF FFFF andi.l  #$ffffff, D0
0229A0: 2040           movea.l D0, A0
0229A2: 302A 0058      move.w  ($58,A2), D0
0229A6: 6A02           bpl     $229aa
0229A8: 7000           moveq   #$0, D0
0229AA: 342A 004C      move.w  ($4c,A2), D2
0229AE: 362A 004E      move.w  ($4e,A2), D3
0229B2: 0642 00E0      addi.w  #$e0, D2
0229B6: 0C42 01C0      cmpi.w  #$1c0, D2
0229BA: 6424           bcc     $229e0
0229BC: 0643 0070      addi.w  #$70, D3
0229C0: 0C43 0170      cmpi.w  #$170, D3
0229C4: 641A           bcc     $229e0
0229C6: 3030 0402      move.w  ($2,A0,D0.w*4), D0
0229CA: 4840           swap    D0
0229CC: 302A 0020      move.w  ($20,A2), D0
0229D0: 4840           swap    D0
0229D2: 4CAA 001C 004C movem.w ($4c,A2), D2-D4
0229D8: 306A 0052      movea.w ($52,A2), A0
0229DC: 4EB8 31A0      jsr     $31a0.w
0229E0: 536A 005A      subq.w  #1, ($5a,A2)
0229E4: 6502           bcs     $229e8
0229E6: 4E75           rts
0229E8: 526A 0058      addq.w  #1, ($58,A2)
0229EC: 202A 00E6      move.l  ($e6,A2), D0
0229F0: 0280 00FF FFFF andi.l  #$ffffff, D0
0229F6: 2040           movea.l D0, A0
0229F8: 302A 0058      move.w  ($58,A2), D0
0229FC: 3030 0402      move.w  ($2,A0,D0.w*4), D0
022A00: 6720           beq     $22a22
022A02: 5240           addq.w  #1, D0
022A04: 5340           subq.w  #1, D0
022A06: 640E           bcc     $22a16
022A08: 426A 0058      clr.w   ($58,A2)
022A0C: 3028 0002      move.w  ($2,A0), D0
022A10: 3550 005A      move.w  (A0), ($5a,A2)
022A14: 4E75           rts
022A16: 302A 0058      move.w  ($58,A2), D0
022A1A: 3570 0400 005A move.w  (A0,D0.w*4), ($5a,A2)
022A20: 4E75           rts
022A22: 426A 005A      clr.w   ($5a,A2)
022A26: 357C FFFF 0058 move.w  #$ffff, ($58,A2)
022A2C: 4E75           rts
022A2E: 202A 00F6      move.l  ($f6,A2), D0
022A32: 0280 00FF FFFF andi.l  #$ffffff, D0
022A38: 2040           movea.l D0, A0
022A3A: 7000           moveq   #$0, D0
022A3C: 302A 0058      move.w  ($58,A2), D0
022A40: 6A02           bpl     $22a44
022A42: 7000           moveq   #$0, D0
022A44: 3030 0200      move.w  (A0,D0.w*2), D0
022A48: D06A 00EC      add.w   ($ec,A2), D0
022A4C: 4CAA 001C 004C movem.w ($4c,A2), D2-D4
022A52: 306A 0052      movea.w ($52,A2), A0
022A56: 4EB8 31A0      jsr     $31a0.w
022A5A: 4E75           rts
022A5C: 202A 00F6      move.l  ($f6,A2), D0
022A60: 0280 00FF FFFF andi.l  #$ffffff, D0
022A66: 2040           movea.l D0, A0
022A68: 7000           moveq   #$0, D0
022A6A: 302A 0058      move.w  ($58,A2), D0
022A6E: 6A02           bpl     $22a72
022A70: 7000           moveq   #$0, D0
022A72: 3030 0200      move.w  (A0,D0.w*2), D0
022A76: 4CAA 001C 004C movem.w ($4c,A2), D2-D4
022A7C: 306A 0052      movea.w ($52,A2), A0
022A80: 4EB8 31A0      jsr     $31a0.w
022A84: 4E75           rts
022A86: 4A40           tst.w   D0
022A88: 6A02           bpl     $22a8c
022A8A: 4440           neg.w   D0
022A8C: 0440 1C00      subi.w  #$1c00, D0
022A90: 6F02           ble     $22a94
022A92: 7000           moveq   #$0, D0
022A94: 0C41 1080      cmpi.w  #$1080, D1
022A98: 6D0E           blt     $22aa8
022A9A: 0441 1080      subi.w  #$1080, D1
022A9E: 3F3C 1080      move.w  #$1080, -(A7)
022AA2: 3F3C 0200      move.w  #$200, -(A7)
022AA6: 601C           bra     $22ac4
022AA8: 0C41 0F80      cmpi.w  #$f80, D1
022AAC: 6C0E           bge     $22abc
022AAE: 0441 0F80      subi.w  #$f80, D1
022AB2: 3F3C 0F80      move.w  #$f80, -(A7)
022AB6: 3F3C 0200      move.w  #$200, -(A7)
022ABA: 6008           bra     $22ac4
022ABC: 3F01           move.w  D1, -(A7)
022ABE: 7200           moveq   #$0, D1
022AC0: 3F3C 0200      move.w  #$200, -(A7)
022AC4: 0812 0000      btst    #$0, (A2)
022AC8: 6702           beq     $22acc
022ACA: 4440           neg.w   D0
022ACC: 4EB8 4DCE      jsr     $4dce.w
022AD0: 4EB8 201A      jsr     $201a.w
022AD4: 48C0           ext.l   D0
022AD6: 0680 0000 0001 addi.l  #$1, D0
022ADC: D080           add.l   D0, D0
022ADE: E480           asr.l   #2, D0
022AE0: C1D7           muls.w  (A7), D0
022AE2: D080           add.l   D0, D0
022AE4: D080           add.l   D0, D0
022AE6: 4840           swap    D0
022AE8: 48C1           ext.l   D1
022AEA: 0681 0000 0001 addi.l  #$1, D1
022AF0: D281           add.l   D1, D1
022AF2: E481           asr.l   #2, D1
022AF4: C3DF           muls.w  (A7)+, D1
022AF6: D281           add.l   D1, D1
022AF8: D281           add.l   D1, D1
022AFA: 4841           swap    D1
022AFC: 0812 0000      btst    #$0, (A2)
022B00: 6706           beq     $22b08
022B02: 0440 1C00      subi.w  #$1c00, D0
022B06: 6004           bra     $22b0c
022B08: 0640 1C00      addi.w  #$1c00, D0
022B0C: D25F           add.w   (A7)+, D1
022B0E: 4E75           rts

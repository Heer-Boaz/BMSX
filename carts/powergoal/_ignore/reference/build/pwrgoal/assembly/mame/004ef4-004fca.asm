004EF4: 342D 3B68      move.w  ($3b68,A5), D2
004EF8: 3002           move.w  D2, D0
004EFA: 4EB8 200A      jsr     $200a.w
004EFE: 6750           beq     $4f50
004F00: C142           exg     D0, D2
004F02: 4EB8 200E      jsr     $200e.w
004F06: 6772           beq     $4f7a
004F08: 48C2           ext.l   D2
004F0A: E18A           lsl.l   #8, D2
004F0C: 85C0           divs.w  D0, D2
004F0E: 6940           bvs     $4f50
004F10: 6768           beq     $4f7a
004F12: 48C2           ext.l   D2
004F14: 4CAD 0009 3B4E movem.w ($3b4e,A5), D0/D3
004F1A: C1C2           muls.w  D2, D0
004F1C: E18B           lsl.l   #8, D3
004F1E: 9680           sub.l   D0, D3
004F20: 4CAA 0003 0006 movem.w ($6,A2), D0-D1
004F26: 4840           swap    D0
004F28: 4240           clr.w   D0
004F2A: 4C42 0800      divs.l  D2, D0; (2+)
004F2E: E189           lsl.l   #8, D1
004F30: D081           add.l   D1, D0
004F32: 223C FFFF 0000 move.l  #$ffff0000, D1
004F38: 83C2           divs.w  D2, D1
004F3A: 9083           sub.l   D3, D0
004F3C: 4441           neg.w   D1
004F3E: D242           add.w   D2, D1
004F40: 48C1           ext.l   D1
004F42: 4C41 0800      divs.l  D1, D0; (2+)
004F46: 3200           move.w  D0, D1
004F48: C3C2           muls.w  D2, D1
004F4A: D283           add.l   D3, D1
004F4C: E081           asr.l   #8, D1
004F4E: 6008           bra     $4f58
004F50: 302A 0006      move.w  ($6,A2), D0
004F54: 322D 3B50      move.w  ($3b50,A5), D1
004F58: 48A7 C000      movem.w D0-D1, -(A7)
004F5C: 906D 3B4E      sub.w   ($3b4e,A5), D0
004F60: 926D 3B50      sub.w   ($3b50,A5), D1
004F64: 4EBA FE68      jsr     (-$198,PC) ; ($4dce)
004F68: 902D 3B69      sub.b   ($3b69,A5), D0
004F6C: 0600 0010      addi.b  #$10, D0
004F70: 0400 0021      subi.b  #$21, D0
004F74: 4C9F 0003      movem.w (A7)+, D0-D1
004F78: 4E75           rts
004F7A: 302D 3B4E      move.w  ($3b4e,A5), D0
004F7E: 322A 0008      move.w  ($8,A2), D1
004F82: 60D4           bra     $4f58
004F84: 4840           swap    D0
004F86: 4240           clr.w   D0
004F88: 4840           swap    D0
004F8A: 222D 3B74      move.l  ($3b74,A5), D1
004F8E: 4C00 1801      muls.l  D0, D1; (2+)
004F92: C0C0           mulu.w  D0, D0
004F94: 2F00           move.l  D0, -(A7)
004F96: 203C FFFF 2000 move.l  #$ffff2000, D0
004F9C: 082D 0005 3B48 btst    #$5, ($3b48,A5)
004FA2: 6606           bne     $4faa
004FA4: 203C FFFF 2000 move.l  #$ffff2000, D0
004FAA: 4C1F 0800      muls.l  (A7)+, D0; (2+)
004FAE: D081           add.l   D1, D0
004FB0: 4840           swap    D0
004FB2: D06D 3B52      add.w   ($3b52,A5), D0
004FB6: 4E75           rts
004FB8: 9001           sub.b   D1, D0
004FBA: 6604           bne     $4fc0
004FBC: 4880           ext.w   D0
004FBE: 4E75           rts
004FC0: 5BC0           smi     D0
004FC2: 0000 0001      ori.b   #$1, D0
004FC6: 4880           ext.w   D0
004FC8: 4E75           rts

01FA2E: 302A 005E      move.w  ($5e,A2), D0
01FA32: 342E 0026      move.w  ($26,A6), D2
01FA36: 4EB8 201A      jsr     $201a.w
01FA3A: 48C0           ext.l   D0
01FA3C: 0680 0000 0001 addi.l  #$1, D0
01FA42: E280           asr.l   #1, D0
01FA44: C1C2           muls.w  D2, D0
01FA46: D080           add.l   D0, D0
01FA48: D080           add.l   D0, D0
01FA4A: 4840           swap    D0
01FA4C: 48C1           ext.l   D1
01FA4E: 0681 0000 0001 addi.l  #$1, D1
01FA54: E281           asr.l   #1, D1
01FA56: C3C2           muls.w  D2, D1
01FA58: D281           add.l   D1, D1
01FA5A: D281           add.l   D1, D1
01FA5C: 4841           swap    D1
01FA5E: 362A 0006      move.w  ($6,A2), D3
01FA62: 382A 0008      move.w  ($8,A2), D4
01FA66: 343C 0020      move.w  #$20, D2
01FA6A: D640           add.w   D0, D3
01FA6C: D841           add.w   D1, D4
01FA6E: 51CA FFFA      dbra    D2, $1fa6a
01FA72: 3003           move.w  D3, D0
01FA74: 3204           move.w  D4, D1
01FA76: 4E75           rts
01FA78: B02A 005F      cmp.b   ($5f,A2), D0
01FA7C: 6718           beq     $1fa96
01FA7E: 7200           moveq   #$0, D1
01FA80: 122A 005F      move.b  ($5f,A2), D1
01FA84: 9200           sub.b   D0, D1
01FA86: 6A08           bpl     $1fa90
01FA88: 062A 0001 005F addi.b  #$1, ($5f,A2)
01FA8E: 6006           bra     $1fa96
01FA90: 042A 0001 005F subi.b  #$1, ($5f,A2)
01FA96: 4E75           rts
01FA98: 206A 0066      movea.l ($66,A2), A0
01FA9C: 4A28 0016      tst.b   ($16,A0)
01FAA0: 6606           bne     $1faa8
01FAA2: 7000           moveq   #$0, D0
01FAA4: 5340           subq.w  #1, D0
01FAA6: 4E75           rts
01FAA8: 7000           moveq   #$0, D0
01FAAA: 4E75           rts
01FAAC: 4A2D 39DE      tst.b   ($39de,A5)
01FAB0: 6604           bne     $1fab6
01FAB2: 7000           moveq   #$0, D0
01FAB4: 4E75           rts
01FAB6: 4A2D 3A5E      tst.b   ($3a5e,A5)
01FABA: 6604           bne     $1fac0
01FABC: 7000           moveq   #$0, D0
01FABE: 4E75           rts
01FAC0: 7000           moveq   #$0, D0
01FAC2: 5340           subq.w  #1, D0
01FAC4: 4E75           rts
01FAC6: 4EBA FFE4      jsr     (-$1c,PC) ; ($1faac)
01FACA: 6B4E           bmi     $1fb1a
01FACC: 4EBA FFCA      jsr     (-$36,PC) ; ($1fa98)
01FAD0: 6A2A           bpl     $1fafc
01FAD2: 302D 1B9C      move.w  ($1b9c,A5), D0
01FAD6: 0240 001F      andi.w  #$1f, D0
01FADA: 41FA 0042      lea     ($42,PC) ; ($1fb1e), A0
01FADE: 3570 0600 0040 move.w  (A0,D0.w*8), ($40,A2)
01FAE4: 3570 0602 00FA move.w  ($2,A0,D0.w*8), ($fa,A2)
01FAEA: 3230 0604      move.w  ($4,A0,D0.w*8), D1
01FAEE: 1541 0047      move.b  D1, ($47,A2)
01FAF2: 3230 0606      move.w  ($6,A0,D0.w*8), D1
01FAF6: 1541 00FC      move.b  D1, ($fc,A2)
01FAFA: 4E75           rts
01FAFC: 357C 001A 0040 move.w  #$1a, ($40,A2)
01FB02: 357C 001F 00FA move.w  #$1f, ($fa,A2)
01FB08: 323C 0058      move.w  #$58, D1
01FB0C: 1541 0047      move.b  D1, ($47,A2)
01FB10: 323C 0048      move.w  #$48, D1
01FB14: 1541 00FC      move.b  D1, ($fc,A2)
01FB18: 4E75           rts
01FB1A: 7007           moveq   #$7, D0
01FB1C: 60BC           bra     $1fada

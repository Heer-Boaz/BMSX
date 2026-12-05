02FA2A: 4EBA 008A      jsr     ($8a,PC) ; ($2fab6)
02FA2E: 6056           bra     $2fa86
02FA30: 4EBA 00B6      jsr     ($b6,PC) ; ($2fae8)
02FA34: 4A6A 0088      tst.w   ($88,A2)
02FA38: 664C           bne     $2fa86
02FA3A: 4EF9 0001 4CD4 jmp     $14cd4.l
02FA40: 0C6D 01B0 3B52 cmpi.w  #$1b0, ($3b52,A5)
02FA46: 622C           bhi     $2fa74
02FA48: 362D 3B68      move.w  ($3b68,A5), D3
02FA4C: 966A 0070      sub.w   ($70,A2), D3
02FA50: 0603 00A8      addi.b  #-$58, D3
02FA54: 0C03 0050      cmpi.b  #$50, D3
02FA58: 621A           bhi     $2fa74
02FA5A: 0C6D 0020 3B6A cmpi.w  #$20, ($3b6a,A5)
02FA60: 6312           bls     $2fa74
02FA62: 342A 0044      move.w  ($44,A2), D2
02FA66: 302A 0070      move.w  ($70,A2), D0
02FA6A: 3540 005C      move.w  D0, ($5c,A2)
02FA6E: 4EBA 0078      jsr     ($78,PC) ; ($2fae8)
02FA72: 6012           bra     $2fa86
02FA74: 342A 0040      move.w  ($40,A2), D2
02FA78: 5A42           addq.w  #5, D2
02FA7A: 302A 0074      move.w  ($74,A2), D0
02FA7E: 3540 005C      move.w  D0, ($5c,A2)
02FA82: 4EBA 0032      jsr     ($32,PC) ; ($2fab6)
02FA86: 302A 005C      move.w  ($5c,A2), D0
02FA8A: 322D 8114      move.w  (-$7eec,A5), D1
02FA8E: 0241 0003      andi.w  #$3, D1
02FA92: 6606           bne     $2fa9a
02FA94: 3540 000C      move.w  D0, ($c,A2)
02FA98: 6004           bra     $2fa9e
02FA9A: 302A 000C      move.w  ($c,A2), D0
02FA9E: 4EB9 0001 70B0 jsr     $170b0.l
02FAA4: 4EB9 0001 6F38 jsr     $16f38.l
02FAAA: 4EB9 0000 50F0 jsr     $50f0.l
02FAB0: 4EF9 0001 7AA4 jmp     $17aa4.l
02FAB6: 302A 0088      move.w  ($88,A2), D0
02FABA: B042           cmp.w   D2, D0
02FABC: 641C           bcc     $2fada
02FABE: B06A 0044      cmp.w   ($44,A2), D0
02FAC2: 651C           bcs     $2fae0
02FAC4: 3202           move.w  D2, D1
02FAC6: 9240           sub.w   D0, D1
02FAC8: E849           lsr.w   #4, D1
02FACA: 6602           bne     $2face
02FACC: 7201           moveq   #$1, D1
02FACE: D041           add.w   D1, D0
02FAD0: B042           cmp.w   D2, D0
02FAD2: 6406           bcc     $2fada
02FAD4: 3540 0088      move.w  D0, ($88,A2)
02FAD8: 4E75           rts
02FADA: 3542 0088      move.w  D2, ($88,A2)
02FADE: 4E75           rts
02FAE0: 356A 0044 0088 move.w  ($44,A2), ($88,A2)
02FAE6: 4E75           rts
02FAE8: 3002           move.w  D2, D0
02FAEA: 906A 0088      sub.w   ($88,A2), D0
02FAEE: 6714           beq     $2fb04
02FAF0: E640           asr.w   #3, D0
02FAF2: 6602           bne     $2faf6
02FAF4: 7001           moveq   #$1, D0
02FAF6: D06A 0088      add.w   ($88,A2), D0
02FAFA: B440           cmp.w   D0, D2
02FAFC: 6E06           bgt     $2fb04
02FAFE: 3540 0088      move.w  D0, ($88,A2)
02FB02: 4E75           rts
02FB04: 3542 0088      move.w  D2, ($88,A2)
02FB08: 4E75           rts
02FB0A: 0C6D 0003 0090 cmpi.w  #$3, ($90,A5)
02FB10: 670C           beq     $2fb1e
02FB12: 356A 0070 005C move.w  ($70,A2), ($5c,A2)
02FB18: 4EF9 0001 4CD4 jmp     $14cd4.l
02FB1E: 4CAD 0003 014C movem.w ($14c,A5), D0-D1
02FB24: 906A 0006      sub.w   ($6,A2), D0
02FB28: 926A 0008      sub.w   ($8,A2), D1
02FB2C: 4EB9 0002 BC3A jsr     $2bc3a.l
02FB32: 3540 005C      move.w  D0, ($5c,A2)
02FB36: 4EF9 0001 4CD4 jmp     $14cd4.l

032BD8: 08D2 0005      bset    #$5, (A2)
032BDC: 426A 0088      clr.w   ($88,A2)
032BE0: 356A 005C 005E move.w  ($5c,A2), ($5e,A2)
032BE6: 426A 000A      clr.w   ($a,A2)
032BEA: 426A 009A      clr.w   ($9a,A2)
032BEE: 7C14           moveq   #$14, D6
032BF0: 7E0E           moveq   #$e, D7
032BF2: 206A 007A      movea.l ($7a,A2), A0
032BF6: 0828 0005 0001 btst    #$5, ($1,A0)
032BFC: 6654           bne     $32c52
032BFE: 4A6D 0090      tst.w   ($90,A5)
032C02: 664E           bne     $32c52
032C04: 316A 005E 005E move.w  ($5e,A2), ($5e,A0)
032C0A: 316A 005E 005C move.w  ($5e,A2), ($5c,A0)
032C10: 0050 C000      ori.w   #$c000, (A0)
032C14: 08E8 0006 003D bset    #$6, ($3d,A0)
032C1A: 214A 0082      move.l  A2, ($82,A0)
032C1E: 3F28 0022      move.w  ($22,A0), -(A7)
032C22: 4EB8 0B8A      jsr     $b8a.w
032C26: 544F           addq.w  #2, A7
032C28: 3F3C 006A      move.w  #$6a, -(A7)
032C2C: 4EB8 1886      jsr     $1886.w
032C30: 548F           addq.l  #2, A7
032C32: 0828 0006 0001 btst    #$6, ($1,A0)
032C38: 6718           beq     $32c52
032C3A: 4EB9 0002 B22A jsr     $2b22a.l
032C40: 3B6A 005C 3B68 move.w  ($5c,A2), ($3b68,A5)
032C46: 3B6A 0006 3B4E move.w  ($6,A2), ($3b4e,A5)
032C4C: 3B6A 0008 3B50 move.w  ($8,A2), ($3b50,A5)
032C52: 357C 0004 0058 move.w  #$4, ($58,A2)
032C58: 357C 0003 005A move.w  #$3, ($5a,A2)
032C5E: 536A 0058      subq.w  #1, ($58,A2)
032C62: 6B10           bmi     $32c74
032C64: 4EBA 009C      jsr     ($9c,PC) ; ($32d02)
032C68: 3F3C 0001      move.w  #$1, -(A7)
032C6C: 4EB8 0974      jsr     $974.w
032C70: 544F           addq.w  #2, A7
032C72: 60EA           bra     $32c5e
032C74: 357C 0000 005A move.w  #$0, ($5a,A2)
032C7A: 3B7C 0006 0836 move.w  #$6, ($836,A5)
032C80: 4EBA 0056      jsr     ($56,PC) ; ($32cd8)
032C84: 4A6A 000A      tst.w   ($a,A2)
032C88: 6B10           bmi     $32c9a
032C8A: 4EBA 0076      jsr     ($76,PC) ; ($32d02)
032C8E: 3F3C 0001      move.w  #$1, -(A7)
032C92: 4EB8 0974      jsr     $974.w
032C96: 544F           addq.w  #2, A7
032C98: 60E6           bra     $32c80
032C9A: 426A 0004      clr.w   ($4,A2)
032C9E: 426A 000A      clr.w   ($a,A2)
032CA2: 0892 0005      bclr    #$5, (A2)
032CA6: 357C 0006 0058 move.w  #$6, ($58,A2)
032CAC: 357C 0003 005A move.w  #$3, ($5a,A2)
032CB2: 536A 0058      subq.w  #1, ($58,A2)
032CB6: 6B10           bmi     $32cc8
032CB8: 4EBA 0048      jsr     ($48,PC) ; ($32d02)
032CBC: 3F3C 0001      move.w  #$1, -(A7)
032CC0: 4EB8 0974      jsr     $974.w
032CC4: 544F           addq.w  #2, A7
032CC6: 60EA           bra     $32cb2
032CC8: 082A 0006 0001 btst    #$6, ($1,A2)
032CCE: 6706           beq     $32cd6
032CD0: 08AD 0003 3B48 bclr    #$3, ($3b48,A5)
032CD6: 4E75           rts
032CD8: 3546 0004      move.w  D6, ($4,A2)
032CDC: 302A 005E      move.w  ($5e,A2), D0
032CE0: 3206           move.w  D6, D1
032CE2: 4EB8 2062      jsr     $2062.w
032CE6: D16A 0006      add.w   D0, ($6,A2)
032CEA: D36A 0008      add.w   D1, ($8,A2)
032CEE: DF6A 009A      add.w   D7, ($9a,A2)
032CF2: 302A 009A      move.w  ($9a,A2), D0
032CF6: E240           asr.w   #1, D0
032CF8: 3540 000A      move.w  D0, ($a,A2)
032CFC: 5546           subq.w  #2, D6
032CFE: 5747           subq.w  #3, D7
032D00: 4E75           rts
032D02: 302A 005A      move.w  ($5a,A2), D0
032D06: 6612           bne     $32d1a
032D08: 0640 13D1      addi.w  #$13d1, D0
032D0C: 4EB9 0001 7960 jsr     $17960.l
032D12: 7A00           moveq   #$0, D5
032D14: 4EF9 0001 77FA jmp     $177fa.l
032D1A: E748           lsl.w   #3, D0
032D1C: 0640 0F7C      addi.w  #$f7c, D0
032D20: 4EF9 0001 796E jmp     $1796e.l
032D26: 4EBA 000E      jsr     ($e,PC) ; ($32d36)
032D2A: 3F3C 0001      move.w  #$1, -(A7)
032D2E: 4EB8 0974      jsr     $974.w
032D32: 544F           addq.w  #2, A7
032D34: 4E75           rts
032D36: 4CAA 000C 0006 movem.w ($6,A2), D2-D3
032D3C: 4EB8 4580      jsr     $4580.w
032D40: 3202           move.w  D2, D1
032D42: 0641 00E0      addi.w  #$e0, D1
032D46: 0C41 01C0      cmpi.w  #$1c0, D1
032D4A: 647C           bcc     $32dc8
032D4C: 3203           move.w  D3, D1
032D4E: 0641 0080      addi.w  #$80, D1
032D52: 0C41 0180      cmpi.w  #$180, D1
032D56: 6470           bcc     $32dc8
032D58: 2540 0054      move.l  D0, ($54,A2)
032D5C: 7A00           moveq   #$0, D5
032D5E: 0C80 0002 0000 cmpi.l  #$20000, D0
032D64: 6404           bcc     $32d6a
032D66: D080           add.l   D0, D0
032D68: 7A03           moveq   #$3, D5
032D6A: 4EB8 4730      jsr     $4730.w
032D6E: 48AA 001C 004C movem.w D2-D4, ($4c,A2)
032D74: 3548 0052      move.w  A0, ($52,A2)
032D78: 302A 0020      move.w  ($20,A2), D0
032D7C: 4840           swap    D0
032D7E: 302A 0088      move.w  ($88,A2), D0
032D82: 3200           move.w  D0, D1
032D84: E649           lsr.w   #3, D1
032D86: 9041           sub.w   D1, D0
032D88: E249           lsr.w   #1, D1
032D8A: 9041           sub.w   D1, D0
032D8C: 0C40 000A      cmpi.w  #$a, D0
032D90: 6404           bcc     $32d96
032D92: 303C 000A      move.w  #$a, D0
032D96: E648           lsr.w   #3, D0
032D98: D06A 0058      add.w   ($58,A2), D0
032D9C: 0C40 0040      cmpi.w  #$40, D0
032DA0: 6502           bcs     $32da4
032DA2: 4240           clr.w   D0
032DA4: 3540 0058      move.w  D0, ($58,A2)
032DA8: 0240 0078      andi.w  #$78, D0
032DAC: 322A 005E      move.w  ($5e,A2), D1
032DB0: 0601 0010      addi.b  #$10, D1
032DB4: EA49           lsr.w   #5, D1
032DB6: D041           add.w   D1, D0
032DB8: DA6D FC48      add.w   (-$3b8,A5), D5
032DBC: D07B 5320 0012 add.w   ($12,PC,D5.w*2), D0
032DC2: 4EF9 0000 31A0 jmp     $31a0.l
032DC8: 48AA 001C 004C movem.w D2-D4, ($4c,A2)
032DCE: 4E75           rts

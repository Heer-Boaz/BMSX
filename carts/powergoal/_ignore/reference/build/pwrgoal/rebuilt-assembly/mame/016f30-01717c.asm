016F30: 6100 0006      bsr     $16f38
016F34: 6000 017A      bra     $170b0
016F38: 302A 0088      move.w  ($88,A2), D0
016F3C: 3540 0004      move.w  D0, ($4,A2)
016F40: 302A 005C      move.w  ($5c,A2), D0
016F44: 322A 0004      move.w  ($4,A2), D1
016F48: 4EB8 2062      jsr     $2062.w
016F4C: D16A 0006      add.w   D0, ($6,A2)
016F50: D36A 0008      add.w   D1, ($8,A2)
016F54: 322A 0008      move.w  ($8,A2), D1
016F58: 4A2D 0126      tst.b   ($126,A5)
016F5C: 660A           bne     $16f68
016F5E: 4A6D FC4A      tst.w   (-$3b6,A5)
016F62: 6604           bne     $16f68
016F64: 6100 0008      bsr     $16f6e
016F68: 302A 005C      move.w  ($5c,A2), D0
016F6C: 4E75           rts
016F6E: 48A7 F080      movem.w D0-D3/A0, -(A7)
016F72: 4CAA 000C 0006 movem.w ($6,A2), D2-D3
016F78: 4EB8 4580      jsr     $4580.w
016F7C: 3202           move.w  D2, D1
016F7E: 0641 00E0      addi.w  #$e0, D1
016F82: 0C41 01C0      cmpi.w  #$1c0, D1
016F86: 640C           bcc     $16f94
016F88: 3203           move.w  D3, D1
016F8A: 0641 0080      addi.w  #$80, D1
016F8E: 0C41 0180      cmpi.w  #$180, D1
016F92: 6506           bcs     $16f9a
016F94: 4C9F 010F      movem.w (A7)+, D0-D3/A0
016F98: 4E75           rts
016F9A: 4C9F 010F      movem.w (A7)+, D0-D3/A0
016F9E: 48A7 C000      movem.w D0-D1, -(A7)
016FA2: 302A 0006      move.w  ($6,A2), D0
016FA6: 6A02           bpl     $16faa
016FA8: 4440           neg.w   D0
016FAA: 322A 0008      move.w  ($8,A2), D1
016FAE: 0C41 0100      cmpi.w  #$100, D1
016FB2: 6C10           bge     $16fc4
016FB4: 357C 0100 0008 move.w  #$100, ($8,A2)
016FBA: 426A 0004      clr.w   ($4,A2)
016FBE: 4C9F 0003      movem.w (A7)+, D0-D1
016FC2: 4E75           rts
016FC4: 0C41 1FC0      cmpi.w  #$1fc0, D1
016FC8: 6F10           ble     $16fda
016FCA: 357C 1FC0 0008 move.w  #$1fc0, ($8,A2)
016FD0: 426A 0004      clr.w   ($4,A2)
016FD4: 4C9F 0003      movem.w (A7)+, D0-D1
016FD8: 4E75           rts
016FDA: 0C41 0D00      cmpi.w  #$d00, D1
016FDE: 6F00 00A4      ble     $17084
016FE2: 0C41 1300      cmpi.w  #$1300, D1
016FE6: 6C00 0074      bge     $1705c
016FEA: 0C40 1C04      cmpi.w  #$1c04, D0
016FEE: 6D26           blt     $17016
016FF0: 0C40 1CA0      cmpi.w  #$1ca0, D0
016FF4: 6F3A           ble     $17030
016FF6: 0C40 1D00      cmpi.w  #$1d00, D0
016FFA: 6F20           ble     $1701c
016FFC: 0C40 1D40      cmpi.w  #$1d40, D0
017000: 6C14           bge     $17016
017002: 303C 1D40      move.w  #$1d40, D0
017006: 4A6A 0006      tst.w   ($6,A2)
01700A: 6A02           bpl     $1700e
01700C: 4440           neg.w   D0
01700E: 3540 0006      move.w  D0, ($6,A2)
017012: 426A 0004      clr.w   ($4,A2)
017016: 4C9F 0003      movem.w (A7)+, D0-D1
01701A: 4E75           rts
01701C: 303C 1CA0      move.w  #$1ca0, D0
017020: 4A6A 0006      tst.w   ($6,A2)
017024: 6A02           bpl     $17028
017026: 4440           neg.w   D0
017028: 3540 0006      move.w  D0, ($6,A2)
01702C: 426A 0004      clr.w   ($4,A2)
017030: 0C41 0D40      cmpi.w  #$d40, D1
017034: 6C10           bge     $17046
017036: 357C 0D40 0008 move.w  #$d40, ($8,A2)
01703C: 426A 0004      clr.w   ($4,A2)
017040: 4C9F 0003      movem.w (A7)+, D0-D1
017044: 4E75           rts
017046: 0C41 12C0      cmpi.w  #$12c0, D1
01704A: 6F0A           ble     $17056
01704C: 357C 12C0 0008 move.w  #$12c0, ($8,A2)
017052: 426A 0004      clr.w   ($4,A2)
017056: 4C9F 0003      movem.w (A7)+, D0-D1
01705A: 4E75           rts
01705C: 0C40 1C04      cmpi.w  #$1c04, D0
017060: 6D1C           blt     $1707e
017062: 0C40 1D20      cmpi.w  #$1d20, D0
017066: 6F06           ble     $1706e
017068: 4C9F 0003      movem.w (A7)+, D0-D1
01706C: 4E75           rts
01706E: 0C41 1340      cmpi.w  #$1340, D1
017072: 6C0A           bge     $1707e
017074: 357C 1340 0008 move.w  #$1340, ($8,A2)
01707A: 426A 0004      clr.w   ($4,A2)
01707E: 4C9F 0003      movem.w (A7)+, D0-D1
017082: 4E75           rts
017084: 0C40 1C04      cmpi.w  #$1c04, D0
017088: 6D1C           blt     $170a6
01708A: 0C40 1D20      cmpi.w  #$1d20, D0
01708E: 6F06           ble     $17096
017090: 4C9F 0003      movem.w (A7)+, D0-D1
017094: 4E75           rts
017096: 0C41 0CC0      cmpi.w  #$cc0, D1
01709A: 6F0A           ble     $170a6
01709C: 357C 0CC0 0008 move.w  #$cc0, ($8,A2)
0170A2: 426A 0004      clr.w   ($4,A2)
0170A6: 4C9F 0003      movem.w (A7)+, D0-D1
0170AA: 4E75           rts
0170AC: 3540 005C      move.w  D0, ($5c,A2)
0170B0: 0240 00F8      andi.w  #$f8, D0
0170B4: 322A 005E      move.w  ($5e,A2), D1
0170B8: 9041           sub.w   D1, D0
0170BA: 671E           beq     $170da
0170BC: 6508           bcs     $170c6
0170BE: 0C40 0080      cmpi.w  #$80, D0
0170C2: 6508           bcs     $170cc
0170C4: 600A           bra     $170d0
0170C6: 0C40 FF80      cmpi.w  #-$80, D0
0170CA: 6C04           bge     $170d0
0170CC: 5041           addq.w  #8, D1
0170CE: 6002           bra     $170d2
0170D0: 5141           subq.w  #8, D1
0170D2: 0241 00F8      andi.w  #$f8, D1
0170D6: 3541 005E      move.w  D1, ($5e,A2)
0170DA: 4E75           rts
0170DC: 7C50           moveq   #$50, D6
0170DE: 4EB8 4580      jsr     $4580.w
0170E2: 3202           move.w  D2, D1
0170E4: 0641 00E0      addi.w  #$e0, D1
0170E8: 0C41 01C0      cmpi.w  #$1c0, D1
0170EC: 6400 0086      bcc     $17174
0170F0: 3203           move.w  D3, D1
0170F2: 0641 0080      addi.w  #$80, D1
0170F6: 0C41 0180      cmpi.w  #$180, D1
0170FA: 6400 0078      bcc     $17174
0170FE: 2540 0054      move.l  D0, ($54,A2)
017102: 4EB8 4730      jsr     $4730.w
017106: 48AA 001C 004C movem.w D2-D4, ($4c,A2)
01710C: 3548 0052      move.w  A0, ($52,A2)
017110: 302A 0020      move.w  ($20,A2), D0
017114: 4840           swap    D0
017116: 302A 0088      move.w  ($88,A2), D0
01711A: 0C40 000A      cmpi.w  #$a, D0
01711E: 6C04           bge     $17124
017120: 303C 000A      move.w  #$a, D0
017124: E648           lsr.w   #3, D0
017126: D06A 0058      add.w   ($58,A2), D0
01712A: B046           cmp.w   D6, D0
01712C: 6502           bcs     $17130
01712E: 4240           clr.w   D0
017130: 3540 0058      move.w  D0, ($58,A2)
017134: 0240 0078      andi.w  #$78, D0
017138: 082A 0006 0001 btst    #$6, ($1,A2)
01713E: 6720           beq     $17160
017140: 7265           moveq   #$65, D1
017142: 4A00           tst.b   D0
017144: 6708           beq     $1714e
017146: 0C00 0028      cmpi.b  #$28, D0
01714A: 6614           bne     $17160
01714C: 5241           addq.w  #1, D1
01714E: B02D 0842      cmp.b   ($842,A5), D0
017152: 670C           beq     $17160
017154: 1B40 0842      move.b  D0, ($842,A5)
017158: 3F01           move.w  D1, -(A7)
01715A: 4EB8 1886      jsr     $1886.w
01715E: 548F           addq.l  #2, A7
017160: 322A 005E      move.w  ($5e,A2), D1
017164: 0601 0010      addi.b  #$10, D1
017168: EA49           lsr.w   #5, D1
01716A: D041           add.w   D1, D0
01716C: D045           add.w   D5, D0
01716E: 4EF9 0000 31A0 jmp     $31a0.l
017174: 48AA 001C 004C movem.w D2-D4, ($4c,A2)
01717A: 4E75           rts

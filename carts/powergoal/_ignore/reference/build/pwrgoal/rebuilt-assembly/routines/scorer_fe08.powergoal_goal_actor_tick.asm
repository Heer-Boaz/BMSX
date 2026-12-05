; Scorer FE08: EXG programme cursors, exact callbacks, shared WORD tail and real formation arrival
; C: logic/recovered_goal_actor.c :: powergoal_goal_actor_tick
; Contract: coroutine; source SHA256: 5bb8f7ee5664b5c7185e0c49f53ea9ba330cbc5a8b5d93e4680e4839bdf529f2
; Program SHA256: 3e8f8cfb966374c0941b50931986ef3ab346eab99a86c07e055c1386a4e9ed2d
; Entries: 0x00fcd4, 0x00fd40, 0x00fe08, 0x00fe9c, 0x00feb6
; No ABI change. sequence is physical A3, table callback A4 and d6 the full programme cursor. M17 saved D6=50 remains unknown; four arbitrary assignments are fixture variants. FE98 is an isolated direct-entry proof; FD18-FD40 is adjacent unported context. Original opcode execution retains all arithmetic and table reads; external queues and projection have explicit boundary stubs.
; Validation: build/pwrgoal/scorer-fe08/validation.json [historical attestation only; original execution not repeated]
;

; Code interval begins at 0x00f5f0
00F5F0: 4EBADE30                 jsr     (-$21d0,PC) ; ($d422)
00F5F4: 3F3C00B8                 move.w  #$b8, -(A7)
00F5F8: 4EB81A4E                 jsr     $1a4e.w
00F5FC: 548F                     addq.l  #2, A7
00F5FE: 3F3C00BE                 move.w  #$be, -(A7)
00F602: 4EB81A4E                 jsr     $1a4e.w
00F606: 548F                     addq.l  #2, A7
00F608: 3F3C00BA                 move.w  #$ba, -(A7)
00F60C: 4EB81A4E                 jsr     $1a4e.w
00F610: 548F                     addq.l  #2, A7
00F612: 2F3C0000F538             move.l  #$f538, -(A7)
00F618: 3F3C0007                 move.w  #$7, -(A7)
00F61C: 4EB80A8A                 jsr     $a8a.w
00F620: 5C4F                     addq.w  #6, A7
00F622: 2B7C00413B48012A         move.l  #$413b48, ($12a,A5)
00F62A: 08ED0007013E             bset    #$7, ($13e,A5)

; Code interval begins at 0x00fcd4
00FCD4: 3E1B                     move.w  (A3)+, D7
00FCD6: 5347                     subq.w  #1, D7
00FCD8: 6E0A                     bgt     $fce4
00FCDA: 544B                     addq.w  #2, A3
00FCDC: 3E1B                     move.w  (A3)+, D7
00FCDE: 6734                     beq     $fd14
00FCE0: 6A02                     bpl     $fce4
00FCE2: 4E94                     jsr     (A4)
00FCE4: 4CAA000C0006             movem.w ($6,A2), D2-D3
00FCEA: 4EB84580                 jsr     $4580.w
00FCEE: 4EB84730                 jsr     $4730.w
00FCF2: 2005                     move.l  D5, D0
00FCF4: 302DFC48                 move.w  (-$3b8,A5), D0
00FCF8: 303503250782             move.w  ([$782,A5],D0.w*2), D0
00FCFE: 4E71                     nop
00FD00: D053                     add.w   (A3), D0
00FD02: D045                     add.w   D5, D0
00FD04: 4EB831A0                 jsr     $31a0.w
00FD08: 3F3C0001                 move.w  #$1, -(A7)
00FD0C: 4EB80974                 jsr     $974.w
00FD10: 544F                     addq.w  #2, A7
00FD12: 60C2                     bra     $fcd6
00FD14: 6000F8DA                 bra     $f5f0

; Code interval begins at 0x00fd40
00FD40: 4887                     ext.w   D7
00FD42: 3F3C0089                 move.w  #$89, -(A7)
00FD46: 4EB81886                 jsr     $1886.w
00FD4A: 548F                     addq.l  #2, A7
00FD4C: 4E75                     rts

; Code interval begins at 0x00fe08
00FE08: 3B7C00B80786             move.w  #$b8, ($786,A5)
00FE0E: 4EBA0D6A                 jsr     ($d6a,PC) ; ($10b7a)
00FE12: 4EBA0DCE                 jsr     ($dce,PC) ; ($10be2)
00FE16: 7040                     moveq   #$40, D0
00FE18: 0C6A10000008             cmpi.w  #$1000, ($8,A2)
00FE1E: 6A06                     bpl     $fe26
00FE20: 4400                     neg.b   D0
00FE22: 3A3C0003                 move.w  #$3, D5
00FE26: 3540005E                 move.w  D0, ($5e,A2)
00FE2A: 3540005C                 move.w  D0, ($5c,A2)
00FE2E: 4EB81FBE                 jsr     $1fbe.w
00FE32: 0240000C                 andi.w  #$c, D0
00FE36: 207B00C0                 movea.l (-$40,PC,D0.w), A0
00FE3A: 3B580778                 move.w  (A0)+, ($778,A5)
00FE3E: 2C08                     move.l  A0, D6
00FE40: 49FA005A                 lea     ($5a,PC) ; ($fe9c), A4
00FE44: 2B7C0000FD4E0782         move.l  #$fd4e, ($782,A5)
00FE4C: 600C                     bra     $fe5a
00FE4E: 3E1B                     move.w  (A3)+, D7
00FE50: 5347                     subq.w  #1, D7
00FE52: 6E16                     bgt     $fe6a
00FE54: 544B                     addq.w  #2, A3
00FE56: 3E1B                     move.w  (A3)+, D7
00FE58: 660A                     bne     $fe64
00FE5A: CD88                     exg     D6, A0
00FE5C: 47D0                     lea     (A0), A3
00FE5E: D6D8                     adda.w  (A0)+, A3
00FE60: CD88                     exg     D6, A0
00FE62: 60EA                     bra     $fe4e
00FE64: 6A04                     bpl     $fe6a
00FE66: 4887                     ext.w   D7
00FE68: 4E94                     jsr     (A4)
00FE6A: 4CAA000C0006             movem.w ($6,A2), D2-D3
00FE70: 4EB84580                 jsr     $4580.w
00FE74: 4EB84730                 jsr     $4730.w
00FE78: 2005                     move.l  D5, D0
00FE7A: 302DFC48                 move.w  (-$3b8,A5), D0
00FE7E: 303503250782             move.w  ([$782,A5],D0.w*2), D0
00FE84: D053                     add.w   (A3), D0
00FE86: D045                     add.w   D5, D0
00FE88: 4EB831A0                 jsr     $31a0.w
00FE8C: 3F3C0001                 move.w  #$1, -(A7)
00FE90: 4EB80974                 jsr     $974.w
00FE94: 544F                     addq.w  #2, A7
00FE96: 60B8                     bra     $fe50
00FE98: 6000F756                 bra     $f5f0
00FE9C: 3F3C0086                 move.w  #$86, -(A7)
00FEA0: 4EB81886                 jsr     $1886.w
00FEA4: 548F                     addq.l  #2, A7
00FEA6: 536D0778                 subq.w  #1, ($778,A5)
00FEAA: 6E08                     bgt     $feb4
00FEAC: CD88                     exg     D6, A0
00FEAE: 49D0                     lea     (A0), A4
00FEB0: D8D8                     adda.w  (A0)+, A4
00FEB2: CD88                     exg     D6, A0
00FEB4: 4E75                     rts
00FEB6: 584F                     addq.w  #4, A7
00FEB8: 47FAFDCC                 lea     (-$234,PC) ; ($fc86), A3
00FEBC: 7E00                     moveq   #$0, D7
00FEBE: 2B7C0000FC560782         move.l  #$fc56, ($782,A5)
00FEC6: 4A45                     tst.w   D5
00FEC8: 6704                     beq     $fece
00FECA: 3A3C0004                 move.w  #$4, D5
00FECE: 49FAFE70                 lea     (-$190,PC) ; ($fd40), A4
00FED2: 6000FE00                 bra     $fcd4

; ROM DATA 0x00fc56..0x00fc5c exclusive: Three fallback ground body bases 161C
; SHA256 9c4c5d8d766f7f21b989c3e8e9bf1e47029f08b8579ac3166e51a8a0034659a5
00FC56: 161C161C161C                     dc.w $161C, $161C, $161C

; ROM DATA 0x00fc86..0x00fc98 exclusive: Fallback durations/poses: 12:0,4:1,4:2,803C:3,zero; actual intervals11,4,4,60
; SHA256 f71fe4fcc367b79d7c927224d605267c793e0a2af8c2ddd758f17a26ec754f19
00FC86: 000C00000004000100040002803C0003 dc.w $000C, $0000, $0004, $0001, $0004, $0002, $803C, $0003
00FC96: 0000                             dc.w $0000

; ROM DATA 0x00fd4e..0x00fd54 exclusive: Three initial ground body bases 0FCC
; SHA256 3e48f2b1f7e7be2a2d675620a516ba6ce3746e8cf225974de8e162c288adaaac
00FD4E: 0FCC0FCC0FCC                     dc.w $0FCC, $0FCC, $0FCC

; ROM DATA 0x00fd54..0x00fd80 exclusive: Overlapping duration/pose words and FD7E control entry
; SHA256 4818386c13ee2eaf2c837ef5842bd24e278981b5ef4839ae0e9312100250df2f
00FD54: 000A0002000000020001800800000006 dc.w $000A, $0002, $0000, $0002, $0001, $8008, $0000, $0006
00FD64: 0001000A000200000002000180040000 dc.w $0001, $000A, $0002, $0000, $0002, $0001, $8004, $0000
00FD74: 000300010004000200008000         dc.w $0003, $0001, $0004, $0002, $0000, $8000

; ROM DATA 0x00fdf8..0x00fe08 exclusive: Four absolute programme pointers selected by RNG & 000C
; SHA256 5bedb9b3070388adbb90ecb96ff1c0c2171cce3fa0ea1e0fdc5d4f58de416622
00FDF8: 0000FD800000FD9C0000FDBA0000FDD6 dc.l $0000FD80, $0000FD9C, $0000FDBA, $0000FDD6

; ROM DATA 0x00fd80..0x00fd9c exclusive: Counter followed by context-dependent signed self-relative words
; SHA256 7e6a108de8712279850c23b95da5cb20e8b95aad109368fa9f1f1538306c846c
00FD80: 000AFFD2FFD6FFE6FFD2FFD0FFE0FFDE dc.w $000A, $FFD2, $FFD6, $FFE6, $FFD2, $FFD0, $FFE0, $FFDE
00FD90: FFDCFFDAFFD8FFD6011EFFE4         dc.w $FFDC, $FFDA, $FFD8, $FFD6, $011E, $FFE4

; ROM DATA 0x00fd9c..0x00fdba exclusive: Counter followed by context-dependent signed self-relative words
; SHA256 558bad3c2d7cac88ce8678e3450b0a90b4ab8ddca36ed41da59bfbd758e94417
00FD9C: 000BFFB6FFBAFFB8FFC8FFC6FFB2FFC2 dc.w $000B, $FFB6, $FFBA, $FFB8, $FFC8, $FFC6, $FFB2, $FFC2
00FDAC: FFC0FFBEFFAAFFBAFFB80100FFC6     dc.w $FFC0, $FFBE, $FFAA, $FFBA, $FFB8, $0100, $FFC6

; ROM DATA 0x00fdba..0x00fdd6 exclusive: Counter followed by context-dependent signed self-relative words
; SHA256 3d5595932ec68ec72e9e455ab2ecba27c54f471dd8bfe51af37c918601ef350e
00FDBA: 000AFF98FFAEFFACFF98FFA8FFA6FF92 dc.w $000A, $FF98, $FFAE, $FFAC, $FF98, $FFA8, $FFA6, $FF92
00FDCA: FFA2FFA0FF8CFF9C00E4FFAA         dc.w $FFA2, $FFA0, $FF8C, $FF9C, $00E4, $FFAA

; ROM DATA 0x00fdd6..0x00fdf8 exclusive: Counter followed by context-dependent signed self-relative words
; SHA256 159d0627570e4143e5994b54eb33192aa772e36f12002c02c61e7b126376e9c2
00FDD6: 000DFF7CFF92FF90FF7CFF8CFF8AFF76 dc.w $000D, $FF7C, $FF92, $FF90, $FF7C, $FF8C, $FF8A, $FF76
00FDE6: FF86FF84FF82FF80FF7EFF7CFF7A00C2 dc.w $FF86, $FF84, $FF82, $FF80, $FF7E, $FF7C, $FF7A, $00C2
00FDF6: FF88                             dc.w $FF88

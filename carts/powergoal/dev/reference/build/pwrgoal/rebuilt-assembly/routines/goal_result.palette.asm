; Original nine-slot palette descriptor allocation
; C: logic/recovered_goal_result.c :: palette
; Contract: factored-helper; source SHA256: fce5cb18a2e72a76c0db46b8cb35307f590df8a54b0d1b4c8abe55f8be0d2c70
; Program SHA256: 3e8f8cfb966374c0941b50931986ef3ab346eab99a86c07e055c1386a4e9ed2d
; Entries: 0x0038f8
; Specialized actual style0408/source4317e/timing00040010. Preserves first empty descriptor selection, full-slot failure, WORD busycounter overflow and task3 request. Existing recovered_presentation task394c executes the requested interpolation.
; Validation: build/pwrgoal/goal-result/validation.json [historical attestation only; original execution not repeated]
;

; Code interval begins at 0x0038f8
0038F8: 3F00                     move.w  D0, -(A7)
0038FA: 48E74080                 movem.l D1/A0, -(A7)
0038FE: 3200                     move.w  D0, D1
003900: 024001FF                 andi.w  #$1ff, D0
003904: E9C11542                 bfextu  D1 {21:2}, D1; (2+)
003908: 4EBAFFD2                 jsr     (-$2e,PC) ; ($38dc)
00390C: 4CDF0102                 movem.l (A7)+, D1/A0
003910: 3017                     move.w  (A7), D0
003912: 43EDF73E                 lea     (-$8c2,A5), A1
003916: 7008                     moveq   #$8, D0
003918: 43E9000A                 lea     ($a,A1), A1
00391C: 4A91                     tst.l   (A1)
00391E: 57C8FFF8                 dbeq    D0, $3918
003922: 661E                     bne     $3942
003924: 2281                     move.l  D1, (A1)
003926: 301F                     move.w  (A7)+, D0
003928: 33400004                 move.w  D0, ($4,A1)
00392C: 23480006                 move.l  A0, ($6,A1)
003930: 526DF546                 addq.w  #1, (-$aba,A5)
003934: 2F09                     move.l  A1, -(A7)
003936: 3F3C0003                 move.w  #$3, -(A7)
00393A: 4EB80A8A                 jsr     $a8a.w
00393E: 5C4F                     addq.w  #6, A7
003940: 4E75                     rts
003942: 7000                     moveq   #$0, D0
003944: 5340                     subq.w  #1, D0
003946: 4C9F0001                 movem.w (A7)+, D0
00394A: 4E75                     rts

; ROM DATA 0x04317e..0x0431de exclusive: 48 original packed16-bit presentation palette colours
; SHA256 78880496c2d063211f214eae846630c00127b4337cc6f97f399b38f161bb15ef
04317E: 9990FFFEEEE0CCC0444033300000F008 dc.w $9990, $FFFE, $EEE0, $CCC0, $4440, $3330, $0000, $F008
04318E: D008B008FF0CDD0CCC000BF60AF409E4 dc.w $D008, $B008, $FF0C, $DD0C, $CC00, $0BF6, $0AF4, $09E4
04319E: 07F205F604F203F201C2009009220830 dc.w $07F2, $05F6, $04F2, $03F2, $01C2, $0090, $0922, $0830
0431AE: 0730FB08FA0CFA08FA0AF80EE702C50A dc.w $0730, $FB08, $FA0C, $FA08, $FA0A, $F80E, $E702, $C50A
0431BE: 00000000BBB0BBBECCC0CCCEDDDEEEEE dc.w $0000, $0000, $BBB0, $BBBE, $CCC0, $CCCE, $DDDE, $EEEE
0431CE: FFFE0000000000000000000000000000 dc.w $FFFE, $0000, $0000, $0000, $0000, $0000, $0000, $0000

; ROM DATA 0x003c40..0x003ca0 exclusive: 48 packed colours for the initial blocking copy
; SHA256 ce65609cc564ce3d8cb72d46bc44cd5495afbad7bc61b5edfa0799baa5063191
003C40: FFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFF dc.w $FFFF, $FFFF, $FFFF, $FFFF, $FFFF, $FFFF, $FFFF, $FFFF
003C50: FFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFF dc.w $FFFF, $FFFF, $FFFF, $FFFF, $FFFF, $FFFF, $FFFF, $FFFF
003C60: FFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFF dc.w $FFFF, $FFFF, $FFFF, $FFFF, $FFFF, $FFFF, $FFFF, $FFFF
003C70: FFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFF dc.w $FFFF, $FFFF, $FFFF, $FFFF, $FFFF, $FFFF, $FFFF, $FFFF
003C80: FFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFF dc.w $FFFF, $FFFF, $FFFF, $FFFF, $FFFF, $FFFF, $FFFF, $FFFF
003C90: FFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFF dc.w $FFFF, $FFFF, $FFFF, $FFFF, $FFFF, $FFFF, $FFFF, $FFFF

; ROM DATA 0x045f52..0x045fb2 exclusive: 48 packed colours for the final default-palette restoration
; SHA256 b2a617e607e335f54c8891d93abb0b9ef37534b6bd0aabcdabeb33a0e0a05efc
045F52: 00000000A6EAB6E2B6EEC7E2D7F4D7F8 dc.w $0000, $0000, $A6EA, $B6E2, $B6EE, $C7E2, $D7F4, $D7F8
045F62: E8FE0000000000000000000000000000 dc.w $E8FE, $0000, $0000, $0000, $0000, $0000, $0000, $0000
045F72: 000000005BCE6CD06CDE7DE07DEE8EF0 dc.w $0000, $0000, $5BCE, $6CD0, $6CDE, $7DE0, $7DEE, $8EF0
045F82: 8EFE0000000000000000000000000000 dc.w $8EFE, $0000, $0000, $0000, $0000, $0000, $0000, $0000
045F92: 00000000333E4440444E555066607770 dc.w $0000, $0000, $333E, $4440, $444E, $5550, $6660, $7770
045FA2: 88800000000000000000000000000000 dc.w $8880, $0000, $0000, $0000, $0000, $0000, $0000, $0000

; Oorspronkelijke4730-tekenword met signed camera en ASR.B
; C: logic/recovered_keeper_state6.c :: draw_word
; Contract: factored-helper; source SHA256: 9d6a985c7e55633ed21a014835be3b0c46db1fabc4f0dbbd95b869a2d5d49fce
; Program SHA256: 3e8f8cfb966374c0941b50931986ef3ab346eab99a86c07e055c1386a4e9ed2d
; Entries: 0x004730
; D0.L input scale; compute D4.w with original long wrap, signed word clamp, signed camera angle/height and low-byte ASR/add wrap. D2/D3 preservation matters to the surrounding render helper.
; Validation: build/pwrgoal/keeper-state6/validation.json [historical attestation only; original execution not repeated]
;

; Code interval begins at 0x004730
004730: 7804                     moveq   #$4, D4
004732: 4844                     swap    D4
004734: 9880                     sub.l   D0, D4
004736: ED8C                     lsl.l   #6, D4
004738: 4844                     swap    D4
00473A: 4A44                     tst.w   D4
00473C: 6B16                     bmi     $4754
00473E: 4A6DFC2A                 tst.w   (-$3d6,A5)
004742: 6708                     beq     $474c
004744: 0C6D0050FC2A             cmpi.w  #$50, (-$3d6,A5)
00474A: 6D0C                     blt     $4758
00474C: 1204                     move.b  D4, D1
00474E: E14C                     lsl.w   #8, D4
004750: 1801                     move.b  D1, D4
004752: 4E75                     rts
004754: 7800                     moveq   #$0, D4
004756: 4E75                     rts
004758: 48E73000                 movem.l D2-D3, -(A7)
00475C: 7200                     moveq   #$0, D1
00475E: 322DFC2A                 move.w  (-$3d6,A5), D1
004762: 0C6D0028FC2A             cmpi.w  #$28, (-$3d6,A5)
004768: 6C06                     bge     $4770
00476A: 343C0028                 move.w  #$28, D2
00476E: 6004                     bra     $4774
004770: 343C0050                 move.w  #$50, D2
004774: 9441                     sub.w   D1, D2
004776: 7200                     moveq   #$0, D1
004778: 1204                     move.b  D4, D1
00477A: 0C6D006FFC2C             cmpi.w  #$6f, (-$3d4,A5)
004780: 6F14                     ble     $4796
004782: 0C6D009FFC2C             cmpi.w  #$9f, (-$3d4,A5)
004788: 6F04                     ble     $478e
00478A: E202                     asr.b   #1, D2
00478C: 6008                     bra     $4796
00478E: E202                     asr.b   #1, D2
004790: 1602                     move.b  D2, D3
004792: E203                     asr.b   #1, D3
004794: D403                     add.b   D3, D2
004796: D802                     add.b   D2, D4
004798: E14C                     lsl.w   #8, D4
00479A: 1801                     move.b  D1, D4
00479C: 4CDF000C                 movem.l (A7)+, D2-D3
0047A0: 4E75                     rts

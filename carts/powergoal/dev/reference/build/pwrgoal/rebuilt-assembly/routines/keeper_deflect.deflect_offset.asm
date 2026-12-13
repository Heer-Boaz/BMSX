; Eenmalige vrije-balpositie aan het begin van keeperherstel
; C: logic/recovered_keeper.c :: deflect_offset
; Contract: factored-helper; source SHA256: b9b299f47393b81cebb027d62a198fb2f8cb8850df856cbfa2a0b32834f878aa
; Program SHA256: 3e8f8cfb966374c0941b50931986ef3ab346eab99a86c07e055c1386a4e9ed2d
; Entries: 0x021770
; Acht richtingsafhankelijke X/Y-offsetparen gekozen met actor+ec &7. X wordt na woordoptelling symmetrisch op magnitude1c00 begrensd; Y en hoogte volgen de originele writes. Alleen de C-helper is intern, het origineel is een eigen RTS-subroutine.
; Validation: build/pwrgoal/keeper-deflect/validation.json [historical attestation only; original execution not repeated]
;

; Code interval begins at 0x021770
021770: 48E7C080                 movem.l D0-D1/A0, -(A7)
021774: 302A00EC                 move.w  ($ec,A2), D0
021778: 02400007                 andi.w  #$7, D0
02177C: 41FA0040                 lea     ($40,PC) ; ($217be), A0
021780: 41F00400                 lea     (A0,D0.w*4), A0
021784: 302A0006                 move.w  ($6,A2), D0
021788: 3200                     move.w  D0, D1
02178A: D050                     add.w   (A0), D0
02178C: D250                     add.w   (A0), D1
02178E: 6A02                     bpl     $21792
021790: 4441                     neg.w   D1
021792: 0C411C00                 cmpi.w  #$1c00, D1
021796: 6304                     bls     $2179c
021798: 323C1C00                 move.w  #$1c00, D1
02179C: 4A40                     tst.w   D0
02179E: 6A02                     bpl     $217a2
0217A0: 4441                     neg.w   D1
0217A2: 3B413B4E                 move.w  D1, ($3b4e,A5)
0217A6: 302A0008                 move.w  ($8,A2), D0
0217AA: D0680002                 add.w   ($2,A0), D0
0217AE: 3B403B50                 move.w  D0, ($3b50,A5)
0217B2: 4CDF0103                 movem.l (A7)+, D0-D1/A0
0217B6: 3B6A000A3B52             move.w  ($a,A2), ($3b52,A5)
0217BC: 4E75                     rts

; ROM DATA 0x0217be..0x0217de exclusive: Acht oorspronkelijke X/Y-offsetparen voor balplaatsing na afweer
; SHA256 5ec8766a0669b54f49d03e3c7e1787a6590b0808fbcc64da40eb112edcbf6a3b
0217BE: 00C0000000840084000000C0FF7C0084 dc.w $00C0, $0000, $0084, $0084, $0000, $00C0, $FF7C, $0084
0217CE: FF400000FF7CFF7C0000FF400084FF7C dc.w $FF40, $0000, $FF7C, $FF7C, $0000, $FF40, $0084, $FF7C

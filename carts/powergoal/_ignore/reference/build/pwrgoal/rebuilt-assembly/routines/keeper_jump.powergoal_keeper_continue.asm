; Sprongafweer1cfc6, echte caller en herstel/state-overgang
; C: logic/recovered_keeper.c :: powergoal_keeper_continue
; Contract: partial; source SHA256: b9b299f47393b81cebb027d62a198fb2f8cb8850df856cbfa2a0b32834f878aa
; Program SHA256: 3e8f8cfb966374c0941b50931986ef3ab346eab99a86c07e055c1386a4e9ed2d
; Entries: 0x01c714, 0x01cfc6, 0x01cfd4, 0x01d018, 0x01d02a, 0x01d032, 0x01d04c, 0x01d050
; M10-scope van de grotere keepercoroutine. Readycaller1c714 kiest dit pad bij gewone mode, context24!=0, context33==0 en unsigned randombyte40e860>actor47; hij had contextsnelheid26 al nul gemaakt.1cfc6 selecteert21514, reset de animatietellers en valt door naar1cfd4. Iedere lus leest de hoogte, vraagt grondschaduw3d5 aan, doet gewone213aa-contacttest en bij een echte treffer sound6f,21770-baloffset en2162e-afweer. Dan volgen23448-beweging en16f6e-begrenzing. De body228e2 volgt alleen bij unsigned teller<24, gebruikt de gecachte projectie en gaat via RTS naar1cfd4. Teller>=24 maakt hoogte0; matchstate0 springt dezelfde interval naar het bestaande1cd94-get-up/state9-pad. Andere matchstate vraagt state1 en keert met RTS terug, zonder die get-up uit te voeren. Geen extra yield of hostreset; de originele balloop blijft vrij bij afweer.1d062 is een aparte niet in deze scope vallende actie.
; Validation: build/pwrgoal/keeper-jump/validation.json [historical attestation only; original execution not repeated]
;

; Code interval begins at 0x01c714
01C714: 08D20007                 bset    #$7, (A2)
01C718: 357CFFFF0058             move.w  #$ffff, ($58,A2)
01C71E: 426A005A                 clr.w   ($5a,A2)
01C722: 0C2E00400003             cmpi.b  #$40, ($3,A6)
01C728: 6E00050C                 bgt     $1cc36
01C72C: 426E0026                 clr.w   ($26,A6)
01C730: E9ED00413B48             bfextu  ($3b48,A5) {1:1}, D0; (2+)
01C736: E9D211C1                 bfextu  (A2) {7:1}, D1; (2+)
01C73A: 9240                     sub.w   D0, D1
01C73C: 6604                     bne     $1c742
01C73E: 426E0024                 clr.w   ($24,A6)
01C742: 4A6E0024                 tst.w   ($24,A6)
01C746: 6712                     beq     $1c75a
01C748: 4A2E0033                 tst.b   ($33,A6)
01C74C: 660C                     bne     $1c75a
01C74E: 102DE860                 move.b  (-$17a0,A5), D0
01C752: B02A0047                 cmp.b   ($47,A2), D0
01C756: 6200086E                 bhi     $1cfc6

; Code interval begins at 0x01cfc6
01CFC6: 4EBA454C                 jsr     ($454c,PC) ; ($21514)
01CFCA: 357CFFFF0058             move.w  #$ffff, ($58,A2)
01CFD0: 426A005A                 clr.w   ($5a,A2)
01CFD4: 41FA5806                 lea     ($5806,PC) ; ($227dc), A0
01CFD8: 41E8000A                 lea     ($a,A0), A0
01CFDC: 302E0012                 move.w  ($12,A6), D0
01CFE0: 35700200000A             move.w  (A0,D0.w*2), ($a,A2)
01CFE6: 4CAA000C0006             movem.w ($6,A2), D2-D3
01CFEC: 4EB84580                 jsr     $4580.w
01CFF0: 4EB84716                 jsr     $4716.w
01CFF4: 203C000003D5             move.l  #$3d5, D0
01CFFA: 4EB900003220             jsr     $3220.l
01D000: 4EBA43A8                 jsr     ($43a8,PC) ; ($213aa)
01D004: 6A12                     bpl     $1d018
01D006: 3F3C006F                 move.w  #$6f, -(A7)
01D00A: 4EB81886                 jsr     $1886.w
01D00E: 548F                     addq.l  #2, A7
01D010: 4EBA475E                 jsr     ($475e,PC) ; ($21770)
01D014: 4EBA4618                 jsr     ($4618,PC) ; ($2162e)
01D018: 302A005E                 move.w  ($5e,A2), D0
01D01C: 322E0026                 move.w  ($26,A6), D1
01D020: 4EBA6426                 jsr     ($6426,PC) ; ($23448)
01D024: 4EB900016F6E             jsr     $16f6e.l
01D02A: 0C6E00180012             cmpi.w  #$18, ($12,A6)
01D030: 651E                     bcs     $1d050
01D032: 426A000A                 clr.w   ($a,A2)
01D036: 4A6D0090                 tst.w   ($90,A5)
01D03A: 6710                     beq     $1d04c
01D03C: 357C000100E2             move.w  #$1, ($e2,A2)
01D042: 257C0001D04C00DE         move.l  #$1d04c, ($de,A2)
01D04A: 4E75                     rts
01D04C: 6000FD46                 bra     $1cd94
01D050: 4EBA5890                 jsr     ($5890,PC) ; ($228e2)
01D054: 526E0012                 addq.w  #1, ($12,A6)
01D058: 257C0001CFD400DE         move.l  #$1cfd4, ($de,A2)
01D060: 4E75                     rts

; ROM DATA 0x0227e6..0x022816 exclusive: 24 oorspronkelijke actorhoogtewoorden; de lus leest teller24 nog vóór haar unsigned eindtest
; SHA256 b6a2d8c56ba5c49fe4d5f01990387b8e837b744d5b4132ba79029e572d2cc9c5
0227E6: 0045008400BD00F0011D014401650180 dc.w $0045, $0084, $00BD, $00F0, $011D, $0144, $0165, $0180
0227F6: 019501A401AD01B001B001AD01A40195 dc.w $0195, $01A4, $01AD, $01B0, $01B0, $01AD, $01A4, $0195
022806: 018001650144011D00F000BD00840045 dc.w $0180, $0165, $0144, $011D, $00F0, $00BD, $0084, $0045

; ROM DATA 0x022816..0x022818 exclusive: Afzonderlijke aangrenzende header-read: woord000e op teller24; geen25e bedoelde hoogtecurvestap
; SHA256 9f4917386c45e2c0da0d9b475f1a19cf2db1e929195c6a9f4966ca0d2105b196
022816: 000E                             dc.w $000E

; Palettargets uit descriptor initialiseren
; C: logic/recovered_presentation.c :: powergoal_palette_begin
; Contract: coroutine; source SHA256: a7020bf89131c78f05161b153fd6f15f551937bea7bca09aabe24bcf03c83e1e
; Program SHA256: 3e8f8cfb966374c0941b50931986ef3ab346eab99a86c07e055c1386a4e9ed2d
; Entries: 0x00394c
; Native begin/tick-splitsing van één oorspronkelijke taak. De bounds1..4groepen horen bij het geteste callercontract.
; Validation: build/pwrgoal/presentation/palette-instruction-validation.json [historical attestation only; original execution not repeated]
;

; Code interval begins at 0x00394c
00394C: 205F                     movea.l (A7)+, A0
00394E: 4E56FE74                 link    A6, #-$18c
003952: E9E831030004             bfextu  ($4,A0) {4:3}, D3; (2+)
003958: E94B                     lsl.w   #4, D3
00395A: 0643000F                 addi.w  #$f, D3
00395E: 3D43FFFE                 move.w  D3, (-$2,A6)
003962: 30280004                 move.w  ($4,A0), D0
003966: 024001FF                 andi.w  #$1ff, D0
00396A: ED48                     lsl.w   #6, D0
00396C: 43F001B000440000         lea     ($440000,D0.w), A1
003974: 2D49FFF6                 move.l  A1, (-$a,A6)
003978: 2D50FFFA                 move.l  (A0), (-$6,A6)
00397C: 4A2EFFFA                 tst.b   (-$6,A6)
003980: 6604                     bne     $3986
003982: 50EEFFFA                 st      (-$6,A6)
003986: 4A2EFFFB                 tst.b   (-$5,A6)
00398A: 6606                     bne     $3992
00398C: 1D7C0001FFFB             move.b  #$1, (-$5,A6)
003992: 082800060004             btst    #$6, ($4,A0)
003998: 6614                     bne     $39ae
00399A: 49EEFE74                 lea     (-$18c,A6), A4
00399E: 4A280004                 tst.b   ($4,A0)
0039A2: 6B18                     bmi     $39bc
0039A4: 26680006                 movea.l ($6,A0), A3
0039A8: 4EB83518                 jsr     $3518.w
0039AC: 6028                     bra     $39d6
0039AE: 43EEFE74                 lea     (-$18c,A6), A1
0039B2: 7030                     moveq   #$30, D0
0039B4: 4299                     clr.l   (A1)+
0039B6: 51C8FFFC                 dbra    D0, $39b4
0039BA: 601A                     bra     $39d6
0039BC: 22680006                 movea.l ($6,A0), A1
0039C0: E9E821030004             bfextu  ($4,A0) {4:3}, D2; (2+)
0039C6: 2649                     movea.l A1, A3
0039C8: D6D3                     adda.w  (A3), A3
0039CA: 760F                     moveq   #$f, D3
0039CC: 4EB83518                 jsr     $3518.w
0039D0: 5489                     addq.l  #2, A1
0039D2: 51CAFFF2                 dbra    D2, $39c6

; ROM DATA 0x0034f8..0x003518 exclusive: Kleurintensiteitslookup
; SHA256 d56ec020a98f733d18a448f4705ad120f2011ec85b185cadf7fceca548b18677
0034F8: 002E343A4044484E545A60666C72787E dc.b $00, $2E, $34, $3A, $40, $44, $48, $4E, $54, $5A, $60, $66, $6C, $72, $78, $7E
003508: 848A9098A0A8B0B8C0CAD4DEE8F2FCFF dc.b $84, $8A, $90, $98, $A0, $A8, $B0, $B8, $C0, $CA, $D4, $DE, $E8, $F2, $FC, $FF

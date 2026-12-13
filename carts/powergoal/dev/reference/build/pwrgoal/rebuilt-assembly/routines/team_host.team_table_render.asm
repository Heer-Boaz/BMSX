; Grondduel- en slachtofferbeelden uit oorspronkelijke tabel, pose en facing
; C: preview/team_host.inc :: team_table_render
; Contract: partial; source SHA256: bc02e24ac42077ff661c3d4987d534317f5f92ee0669575c161bc9c55f8085ba
; Program SHA256: 3e8f8cfb966374c0941b50931986ef3ab346eab99a86c07e055c1386a4e9ed2d
; Entries: 0x017388, 0x0179f6, 0x017a60
; 2112 grondduel- en4224 slachtoffergevallen vergelijken de daadwerkelijke hostresultaten met originele179f6/17a60/17388-instructies: graphic-ID en renderwoord op vasteLOD2, volledige lage facingbyte en hoge-woordgrenzen. Render-scaling4716/4730 is een expliciete grens; complete projectie/clipping/enlarged rendering wordt niet geclaimd. De modules leveren bewezen table/pose/facing en draw-timeXYZ; vallen gebruikt post-move positie en bewaard D4, liggen grondhoogte, opstaan pre-move positie. De afzonderlijk bewezen4580/45fa-projectie krijgt die exacte wereldhoogte. De host kiest volledige veldzichtbaarheid. De M10-uitbreiding vergelijkt ook alle1584 forward-fall16aaa-combinaties; achterwaartse16b5e en gedeelde lig-/opstaart behouden hun bestaande bewijs.
; Validation: build/pwrgoal/team-host/validation.json [historical attestation only; original execution not repeated]
;

; Code interval begins at 0x017388
017388: 322DFC48                 move.w  (-$3b8,A5), D1
01738C: 670C                     beq     $1739a
01738E: 0C8000020000             cmpi.l  #$20000, D0
017394: 6404                     bcc     $1739a
017396: D080                     add.l   D0, D0
017398: 7203                     moveq   #$3, D1
01739A: 32331200                 move.w  (A3,D1.w*2), D1
01739E: DA41                     add.w   D1, D5

; Code interval begins at 0x0173ae
0173AE: 302A0020                 move.w  ($20,A2), D0
0173B2: 4840                     swap    D0
0173B4: 302A005E                 move.w  ($5e,A2), D0
0173B8: 06000010                 addi.b  #$10, D0
0173BC: EA48                     lsr.w   #5, D0
0173BE: D045                     add.w   D5, D0
0173C0: 4EF831A0                 jmp     $31a0.w

; Code interval begins at 0x0179f6
0179F6: 322DFC48                 move.w  (-$3b8,A5), D1
0179FA: 670C                     beq     $17a08
0179FC: 0C8000020000             cmpi.l  #$20000, D0
017A02: 6404                     bcc     $17a08
017A04: D080                     add.l   D0, D0
017A06: 7203                     moveq   #$3, D1
017A08: 32331200                 move.w  (A3,D1.w*2), D1
017A0C: DA41                     add.w   D1, D5

; Code interval begins at 0x017a1c
017A1C: 302A0020                 move.w  ($20,A2), D0
017A20: 4840                     swap    D0
017A22: 302A005E                 move.w  ($5e,A2), D0
017A26: 06000010                 addi.b  #$10, D0
017A2A: EA48                     lsr.w   #5, D0
017A2C: D045                     add.w   D5, D0
017A2E: 4EF831A0                 jmp     $31a0.w

; Code interval begins at 0x017a60
017A60: 322DFC48                 move.w  (-$3b8,A5), D1
017A64: 670C                     beq     $17a72
017A66: 0C8000020000             cmpi.l  #$20000, D0
017A6C: 6404                     bcc     $17a72
017A6E: D080                     add.l   D0, D0
017A70: 7203                     moveq   #$3, D1
017A72: 32331200                 move.w  (A3,D1.w*2), D1
017A76: DA41                     add.w   D1, D5

; Code interval begins at 0x017a86
017A86: 302A0020                 move.w  ($20,A2), D0
017A8A: 4840                     swap    D0
017A8C: 302A005E                 move.w  ($5e,A2), D0
017A90: 06000010                 addi.b  #$10, D0
017A94: EA48                     lsr.w   #5, D0
017A96: D045                     add.w   D5, D0
017A98: 4EF831A0                 jmp     $31a0.w

; ROM DATA 0x015b10..0x015b18 exclusive: Vier detailbases van de zes grondduelposes
; SHA256 58621551516aff77aa7aa415ba5f8ca14fed0706310c5a590b1b89d604a10f4d
015B10: 0B66143E143E1A28                 dc.w $0B66, $143E, $143E, $1A28

; ROM DATA 0x015caa..0x015cb2 exclusive: Vier detailbases van de twee herstelposes
; SHA256 36707c212cb7deb9ef87b2e91d8541a4d1cd7ceb361ae034c770bb63e30ab85a
015CAA: 07640CBA0F8C1654                 dc.w $0764, $0CBA, $0F8C, $1654

; ROM DATA 0x016b5e..0x016b66 exclusive: Vier detailbases van de zes slachtoffer-valposes
; SHA256 1905a75fd3ca06f32fc376353c9cf1a840171fc51f255f7d3c0c04c7d8664c96
016B5E: 07740F9C0F9C1664                 dc.w $0774, $0F9C, $0F9C, $1664

; ROM DATA 0x016c06..0x016c0e exclusive: Vier detailbases van de ligpose
; SHA256 c48f0ad7b368dcbd4d494ed5bd253bc1a97902087ce88271d132f5e1ea1a8072
016C06: 07540CAA0F7C1644                 dc.w $0754, $0CAA, $0F7C, $1644

; ROM DATA 0x016c0e..0x016c16 exclusive: Vier detailbases van de drie opstaanposes
; SHA256 38d66212157414c270cc94ef1803f2f3b29a9796a560d72394fe702ba521242a
016C0E: 075C0CB20F84164C                 dc.w $075C, $0CB2, $0F84, $164C

; ROM DATA 0x016aaa..0x016ab2 exclusive: Vier detailbases van de zes voorwaartse16ab2-valposes
; SHA256 31cdee79950e5f6408fed9b8ee40b9b25dcf700b05f2729118157dffbb11c628
016AAA: 082A106C106C171A                 dc.w $082A, $106C, $106C, $171A

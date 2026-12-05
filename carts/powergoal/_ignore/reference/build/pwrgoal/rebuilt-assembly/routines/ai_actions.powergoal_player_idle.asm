; powergoal_player_idle
; C: logic/recovered_player.c :: powergoal_player_idle
; Contract: reconstructed; source SHA256: 3ad8d4fd31e1d7c9c836ffaf38e352a172d82acaac8829f13c055830bc10f740
; Program SHA256: 3e8f8cfb966374c0941b50931986ef3ab346eab99a86c07e055c1386a4e9ed2d
; Entries: 0x014cd4
; 
; Validation: build/pwrgoal/ai-actions/validation.json [historical attestation only; original execution not repeated]
;

; Code interval begins at 0x014cd4
014CD4: 302A005C                 move.w  ($5c,A2), D0
014CD8: 4EBA23D6                 jsr     ($23d6,PC) ; ($170b0)
014CDC: 4A2A0001                 tst.b   ($1,A2)
014CE0: 6B00082E                 bmi     $15510
014CE4: 0C6A05800072             cmpi.w  #$580, ($72,A2)
014CEA: 6E000824                 bgt     $15510
014CEE: 600008DC                 bra     $155cc
014CF2: 4E75                     rts

; Code interval begins at 0x015510
015510: 082A000700B0             btst    #$7, ($b0,A2)
015516: 6654                     bne     $1556c
015518: 0C6A00E000B0             cmpi.w  #$e0, ($b0,A2)
01551E: 6D4C                     blt     $1556c
015520: 0C6A018000B0             cmpi.w  #$180, ($b0,A2)
015526: 6E04                     bgt     $1552c
015528: 526A00B0                 addq.w  #1, ($b0,A2)
01552C: 426A0088                 clr.w   ($88,A2)
015530: 426A0004                 clr.w   ($4,A2)
015534: 0C6A00130022             cmpi.w  #$13, ($22,A2)
01553A: 6710                     beq     $1554c
01553C: 0C6A001E0022             cmpi.w  #$1e, ($22,A2)
015542: 6708                     beq     $1554c
015544: 47F900015500             lea     $15500.l, A3
01554A: 6006                     bra     $15552
01554C: 47F900015508             lea     $15508.l, A3
015552: 7A00                     moveq   #$0, D5
015554: 6100247A                 bsr     $179d0
015558: 3F3C0001                 move.w  #$1, -(A7)
01555C: 4EB80974                 jsr     $974.w
015560: 544F                     addq.w  #2, A7
015562: 4E75                     rts

; Code interval begins at 0x01556c
01556C: 08AA000700B0             bclr    #$7, ($b0,A2)
015572: 526A00B0                 addq.w  #1, ($b0,A2)
015576: 0C6A016000B0             cmpi.w  #$160, ($b0,A2)
01557C: 6C06                     bge     $15584
01557E: 08EA000700B0             bset    #$7, ($b0,A2)
015584: 426A0088                 clr.w   ($88,A2)
015588: 426A0004                 clr.w   ($4,A2)
01558C: 4A2A00AB                 tst.b   ($ab,A2)
015590: 6706                     beq     $15598
015592: 532A00AB                 subq.b  #1, ($ab,A2)
015596: 6010                     bra     $155a8
015598: 157C001200AB             move.b  #$12, ($ab,A2)
01559E: 502A00AA                 addq.b  #8, ($aa,A2)
0155A2: 022A000800AA             andi.b  #$8, ($aa,A2)
0155A8: 47F900015564             lea     $15564.l, A3
0155AE: 7A00                     moveq   #$0, D5
0155B0: 1A2A00AA                 move.b  ($aa,A2), D5
0155B4: 6100241A                 bsr     $179d0
0155B8: 3F3C0001                 move.w  #$1, -(A7)
0155BC: 4EB80974                 jsr     $974.w
0155C0: 544F                     addq.w  #2, A7
0155C2: 4E75                     rts

; Code interval begins at 0x0155cc
0155CC: 426A0088                 clr.w   ($88,A2)
0155D0: 426A0004                 clr.w   ($4,A2)
0155D4: 47F9000155C4             lea     $155c4.l, A3
0155DA: 4A2A00AD                 tst.b   ($ad,A2)
0155DE: 6616                     bne     $155f6
0155E0: 157C001100AD             move.b  #$11, ($ad,A2)
0155E6: 522A00AC                 addq.b  #1, ($ac,A2)
0155EA: 0C2A000300AC             cmpi.b  #$3, ($ac,A2)
0155F0: 6D04                     blt     $155f6
0155F2: 422A00AC                 clr.b   ($ac,A2)
0155F6: 532A00AD                 subq.b  #1, ($ad,A2)
0155FA: 7200                     moveq   #$0, D1
0155FC: 122A00AC                 move.b  ($ac,A2), D1
015600: 7A00                     moveq   #$0, D5
015602: 4A41                     tst.w   D1
015604: 6706                     beq     $1560c
015606: 5341                     subq.w  #1, D1
015608: 5045                     addq.w  #8, D5
01560A: 60F6                     bra     $15602
01560C: 610023C2                 bsr     $179d0
015610: 3F3C0001                 move.w  #$1, -(A7)
015614: 4EB80974                 jsr     $974.w
015618: 544F                     addq.w  #2, A7
01561A: 4E75                     rts

; ROM DATA 0x015500..0x015510 exclusive: Two standing graphic-base sets
; SHA256 076f91fc7429a6c216278880dbb8ebd00be58f90eddc5789b155bb786df86b4e
015500: 0B960E92146E1A581E511F2921E8224A dc.b $0B, $96, $0E, $92, $14, $6E, $1A, $58, $1E, $51, $1F, $29, $21, $E8, $22, $4A

; ROM DATA 0x015564..0x01556c exclusive: Idle two-pose graphic bases
; SHA256 5ff770d81dfbfa11669cdfef644ed1cd334640803d7756d678f44b88a7e43694
015564: 08DE0CDA112617D8                 dc.b $08, $DE, $0C, $DA, $11, $26, $17, $D8

; ROM DATA 0x0155c4..0x0155cc exclusive: Nearby-ball three-pose graphic bases
; SHA256 e74aa914208e976fdbd38d3532318a13fdfeb5ba7a9cbfd6af03abed52e15d89
0155C4: 094A0CF211B9185D                 dc.b $09, $4A, $0C, $F2, $11, $B9, $18, $5D

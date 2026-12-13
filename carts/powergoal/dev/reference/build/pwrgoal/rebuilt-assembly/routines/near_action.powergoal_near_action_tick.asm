; 21 main draws and7 idle draws; contact after phase2 waits
; C: logic/recovered_near_action.c :: powergoal_near_action_tick
; Contract: coroutine; source SHA256: 4429698a9f04785ce64fb2b304fb19b409409a54e07643fe90d8ed020d71b4c6
; Program SHA256: 3e8f8cfb966374c0941b50931986ef3ab346eab99a86c07e055c1386a4e9ed2d
; Entries: 0x015510, 0x01556c, 0x016142, 0x017830, 0x02c7ba
; 21 main draws and7 idle draws; contact after phase2 waits. 1619c RTS vs14ba8 direct reset. Caller3035e MOVEQ0 then caller RTS executes without an extra yield.
; Validation: build/pwrgoal/near-action/validation.json [historical attestation only; original execution not repeated]
;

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

; Code interval begins at 0x016142
016142: 08D20007                 bset    #$7, (A2)
016146: 08D20005                 bset    #$5, (A2)
01614A: 3012                     move.w  (A2), D0
01614C: 426A0088                 clr.w   ($88,A2)
016150: 357C0001000A             move.w  #$1, ($a,A2)
016156: 356A005C005E             move.w  ($5c,A2), ($5e,A2)
01615C: 43FA004A                 lea     ($4a,PC) ; ($161a8), A1
016160: 47FAFFD8                 lea     (-$28,PC) ; ($1613a), A3
016164: 49FA0038                 lea     ($38,PC) ; ($1619e), A4
016168: 7C03                     moveq   #$3, D6
01616A: 610016C4                 bsr     $17830
01616E: 7C06                     moveq   #$6, D6
016170: 6100F39E                 bsr     $15510
016174: 51CEFFFA                 dbra    D6, $16170
016178: 4A2A0096                 tst.b   ($96,A2)
01617C: 670A                     beq     $16188
01617E: 266A00A6                 movea.l ($a6,A2), A3
016182: 4EB900007D98             jsr     $7d98.l
016188: 08920007                 bclr    #$7, (A2)
01618C: 08920005                 bclr    #$5, (A2)
016190: 426A000A                 clr.w   ($a,A2)
016194: 4A2A009E                 tst.b   ($9e,A2)
016198: 6600EA0E                 bne     $14ba8
01619C: 4E75                     rts

; Code interval begins at 0x017830
017830: 426A0096                 clr.w   ($96,A2)
017834: 3E1C                     move.w  (A4)+, D7
017836: 426A0058                 clr.w   ($58,A2)
01783A: 3A11                     move.w  (A1), D5
01783C: 322A005C                 move.w  ($5c,A2), D1
017840: 6702                     beq     $17844
017842: 5645                     addq.w  #3, D5
017844: 48E70E58                 movem.l D4-D6/A1/A3-A4, -(A7)
017848: 6100F93E                 bsr     $17188
01784C: 4CDF1A70                 movem.l (A7)+, D4-D6/A1/A3-A4
017850: 3F3C0001                 move.w  #$1, -(A7)
017854: 4EB80974                 jsr     $974.w
017858: 544F                     addq.w  #2, A7
01785A: 0C6A00020058             cmpi.w  #$2, ($58,A2)
017860: 6654                     bne     $178b6
017862: 4A2A0096                 tst.b   ($96,A2)
017866: 664E                     bne     $178b6
017868: 323C00E0                 move.w  #$e0, D1
01786C: 2006                     move.l  D6, D0
01786E: 343C00E0                 move.w  #$e0, D2
017872: 363C00A0                 move.w  #$a0, D3
017876: 48E70040                 movem.l A1, -(A7)
01787A: 4EB851CE                 jsr     $51ce.w
01787E: 6732                     beq     $178b2
017880: 254800A6                 move.l  A0, ($a6,A2)
017884: 50EA0096                 st      ($96,A2)
017888: 082800060001             btst    #$6, ($1,A0)
01788E: 6706                     beq     $17896
017890: 4EB90002C7BA             jsr     $2c7ba.l
017896: 48E70010                 movem.l A3, -(A7)
01789A: 266A00A6                 movea.l ($a6,A2), A3
01789E: 4EB900007D98             jsr     $7d98.l
0178A4: 4CDF0800                 movem.l (A7)+, A3
0178A8: 3F3C006C                 move.w  #$6c, -(A7)
0178AC: 4EB81886                 jsr     $1886.w
0178B0: 548F                     addq.l  #2, A7
0178B2: 4CDF0200                 movem.l (A7)+, A1
0178B6: 51CFFF82                 dbra    D7, $1783a
0178BA: 526A0058                 addq.w  #1, ($58,A2)
0178BE: 5489                     addq.l  #2, A1
0178C0: 3E1C                     move.w  (A4)+, D7
0178C2: 6A00FF76                 bpl     $1783a
0178C6: 4E75                     rts

; Code interval begins at 0x02c7ba
02C7BA: 41ED39C8                 lea     ($39c8,A5), A0
02C7BE: 08120000                 btst    #$0, (A2)
02C7C2: 6604                     bne     $2c7c8
02C7C4: 41ED3A48                 lea     ($3a48,A5), A0
02C7C8: 302D1B9C                 move.w  ($1b9c,A5), D0
02C7CC: E248                     lsr.w   #1, D0
02C7CE: D068001A                 add.w   ($1a,A0), D0
02C7D2: 4440                     neg.w   D0
02C7D4: 0640002A                 addi.w  #$2a, D0
02C7D8: 1140006C                 move.b  D0, ($6c,A0)
02C7DC: 4E75                     rts

; ROM DATA 0x01619e..0x0161a8 exclusive: DBRA counts 2,3,10,2,ffff
; SHA256 bf085e8683f74952e16a66fe5bd4141ebcaf9314ac27b933abb38b8acac3b8c8
01619E: 00020003000A0002FFFF             dc.w $0002, $0003, $000A, $0002, $FFFF

; ROM DATA 0x0161a8..0x0161b2 exclusive: Pose offsets 0,1,2,1,ffff
; SHA256 5e38309120af8790d83aecccc8ef02ccc38edba66c458f09f9f72a70a4fa9fa5
0161A8: 0000000100020001FFFF             dc.w $0000, $0001, $0002, $0001, $FFFF

; ROM DATA 0x015500..0x015510 exclusive: Two four-word idle LOD base tables
; SHA256 076f91fc7429a6c216278880dbb8ebd00be58f90eddc5789b155bb786df86b4e
015500: 0B960E92146E1A581E511F2921E8224A dc.w $0B96, $0E92, $146E, $1A58, $1E51, $1F29, $21E8, $224A

; ROM DATA 0x015564..0x01556c exclusive: Alternate four-word idle LOD bases
; SHA256 5ff770d81dfbfa11669cdfef644ed1cd334640803d7756d678f44b88a7e43694
015564: 08DE0CDA112617D8                 dc.w $08DE, $0CDA, $1126, $17D8

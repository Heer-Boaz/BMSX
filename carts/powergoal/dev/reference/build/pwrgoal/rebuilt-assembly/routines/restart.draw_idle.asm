; True yielding idle/tired pose helper used by the corneractor
; C: logic/recovered_restart.c :: draw_idle
; Contract: factored-helper; source SHA256: 20f2b00dc1cee3262e176377d277bfb941cc17c57a5e7d463bacbb63c4934093
; Program SHA256: 3e8f8cfb966374c0941b50931986ef3ab346eab99a86c07e055c1386a4e9ed2d
; Entries: 0x015510, 0x01556c
; Original signed actor+b0 timer selects regular or tired path. Tired path preserves byte-sized counterab and toggles poseaa0/8. Both paths zero speeds+88/+4, call ground179d0 and yield1. Native caller stores the correct original return continuation for each invocation; image selection stays in the existing animation subsystem.
; Validation: build/pwrgoal/restart/validation.json [historical attestation only; original execution not repeated]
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

; ROM DATA 0x015500..0x015508 exclusive: Regular fielder idle LOD bases
; SHA256 1dd364df14c88a04bfc41685b3f76e8b5ca364c9e428806d0cfc342b143745a7
015500: 0B960E92146E1A58                 dc.w $0B96, $0E92, $146E, $1A58

; ROM DATA 0x015508..0x015510 exclusive: Regular keeper idle LOD bases
; SHA256 f554cd9b806b9cb162941ae1f9d0d124a21298c96faa611de0b125ccb8cf89f4
015508: 1E511F2921E8224A                 dc.w $1E51, $1F29, $21E8, $224A

; ROM DATA 0x015564..0x01556c exclusive: Tired two-pose LOD bases
; SHA256 5ff770d81dfbfa11669cdfef644ed1cd334640803d7756d678f44b88a7e43694
015564: 08DE0CDA112617D8                 dc.w $08DE, $0CDA, $1126, $17D8

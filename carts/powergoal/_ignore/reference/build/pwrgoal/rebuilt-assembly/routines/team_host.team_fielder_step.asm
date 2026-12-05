; Actieve veldspeler voortzetten en mens/AI opnieuw dispatchen
; C: preview/team_host.inc :: team_fielder_step
; Contract: host-adapter; source SHA256: bc02e24ac42077ff661c3d4987d534317f5f92ee0669575c161bc9c55f8085ba
; Program SHA256: 3e8f8cfb966374c0941b50931986ef3ab346eab99a86c07e055c1386a4e9ed2d
; Entries: 0x014bf0, 0x02f77e
; Nieuwe coroutine-adapter om bestaande gereconstrueerde modules: behoudt dezelfde-update14ba8/14bf0/14bf4-dispatch, AI-loop2f77e, action-completion en echte yieldgrenzen. Een controllerbinding zonder actor.byte1 bit7 maakt geen menselijke besturing. De hele functie is hostcoördinatie, geen claim van volledige scheduler-equivalentie. De vier luchtbalacties3225e/32266/3226e/32276 bewaren hun caller: buitenste selector hervat via2f79a/2f778 en reset2f98a; aanvallende calls hervatten via3110e/3125e zonder die reset. De actie meldt de echte RTS323f4; beide ondersteunde callerpaden hervatten dezelfde update. De atlasadapter kiest oorspronkelijke body/schaduwbeelden op LOD2 en behoudt de oorspronkelijke draw-time wereldpositie; volledige veldzichtbaarheid en schaal blijven hostpresentatie. Grondduel15b18 bewaart zijn defensieve caller316fa: RTS15b94 keert via2f7b8 terug naar2f77e zonder choice-reset. Reset14ba8 blijft dezelfde-update dispatch. Geordende actorcallbacks onderbreken de doelactor via diens bestaande reactiecontinuation; slachtoffer16b66 voert nu vallen, liggen en opstaan uit via recovered_player_reaction. De callback start uitsluitend de doelactorreactie; de aanvaller behoudt zijn eigen grondcoroutine. De terminale JMP14ba8 reset en dispatcht dezelfde update, zonder terugkeer naar de oude16948-dispatcherreturn. Voor de lichaamshoogte wordt het oorspronkelijke levende D4 uit de reactie gebruikt; ground-shadow3d5 behoudt dezelfde wereld-XY maar hoogte0. De menselijke15b18-caller is nog niet aangesloten. Sprongduel32bd8 bewaart de echte bewegingscaller: AI-RTS32cd6 keert via2f7b8 terug naar2f77e zonder choice-reset; menselijk14c10 keert viaBRA terug naar14bf0 zonder14ba8. Callbackb8a vervangt alleen de reactiepositie van het slachtoffer en voert diens actie niet recursief uit. De gekoppelde voorwaartse16ab2-reactie volgt de bestaande teamvolgorde: in het gemeten scenario begint de aanvaller1193 en het team0-slachtoffer1194. Twintig tekenupdates gaan vooraf aan de echte RTS1213; het slachtoffer bereikt zijn reset/AI1279. De drie fasen gebruiken de oorspronkelijke32d02-imagehelper met letterlijke bases, geen verzonnen detailtabel. M11 continues the actual action5 corner via registered168d6, next scheduled actor interval and original e810 coroutine.14ba8 reset and AI execute in the same interval2270. M12 continues31c52/31c5a and31f16/31f1e through their actual32ed4/32f2e RTS, selector resultD0=-1 and retained outer/nested caller. Both native paths use the nested attack tail, without14ba8 or choice-reset; AI resumes in the same interval1788/2497. Neutral play then reaches goal-controller ca22 at412fc8 after2534 complete updates; held8 reaches keeper1daac at4138c8 after2359. M16 connects all four front-ball entries to their original caller class, preserves incoming live D6 knowledge, publishes ordered body/shadow/claim/sound/release events, and resumes the exact selector or nested attacking caller after RTS3198c/31bae in the same actor update. Native adapter code is distinct from the original front-ball ROM bodies.
; Validation: build/pwrgoal/team-host/validation.json [historical attestation only; original execution not repeated]
;

; Code interval begins at 0x014bf0
014BF0: 426A000A                 clr.w   ($a,A2)
014BF4: 4A6D0126                 tst.w   ($126,A5)
014BF8: 6706                     beq     $14c00
014BFA: 610004AC                 bsr     $150a8
014BFE: 60F0                     bra     $14bf0
014C00: 4A2A0001                 tst.b   ($1,A2)
014C04: 6A0C                     bpl     $14c12
014C06: 4A6D0090                 tst.w   ($90,A5)
014C0A: 6606                     bne     $14c12
014C0C: 6100000A                 bsr     $14c18
014C10: 60DE                     bra     $14bf0
014C12: 4EF90002F758             jmp     $2f758.l

; Code interval begins at 0x014cc4
014CC4: 302A005C                 move.w  ($5c,A2), D0
014CC8: 4EB9000050F0             jsr     $50f0.l
014CCE: 4EF900017AA4             jmp     $17aa4.l

; Code interval begins at 0x017aa4
017AA4: 4EFB05210004             jmp     ([$4,PC,D0.w*4])

; Code interval begins at 0x017b12
017B12: 4A32016200660019         tst.b   ([$66,A2],$19)
017B1A: 6626                     bne     $17b42
017B1C: 0C6D00183B84             cmpi.w  #$18, ($3b84,A5)
017B22: 6F5A                     ble     $17b7e
017B24: 10280048                 move.b  ($48,A0), D0
017B28: E200                     asr.b   #1, D0
017B2A: D0280046                 add.b   ($46,A0), D0
017B2E: 322D8114                 move.w  (-$7eec,A5), D1
017B32: 0201001F                 andi.b  #$1f, D1
017B36: 06010004                 addi.b  #$4, D1
017B3A: D22A0046                 add.b   ($46,A2), D1
017B3E: B200                     cmp.b   D0, D1
017B40: 633C                     bls     $17b7e
017B42: 4EF900032BD8             jmp     $32bd8.l
017B48: 4A32016200660019         tst.b   ([$66,A2],$19)
017B50: 6626                     bne     $17b78
017B52: 0C6D00183B84             cmpi.w  #$18, ($3b84,A5)
017B58: 6F24                     ble     $17b7e
017B5A: 10280048                 move.b  ($48,A0), D0
017B5E: E200                     asr.b   #1, D0
017B60: D0280046                 add.b   ($46,A0), D0
017B64: 322D8114                 move.w  (-$7eec,A5), D1
017B68: 0201000F                 andi.b  #$f, D1
017B6C: 06010002                 addi.b  #$2, D1
017B70: D22A0046                 add.b   ($46,A2), D1
017B74: B200                     cmp.b   D0, D1
017B76: 6306                     bls     $17b7e
017B78: 4EF900032BD8             jmp     $32bd8.l

; Code interval begins at 0x02f778
02F778: 4EBA0210                 jsr     ($210,PC) ; ($2f98a)
02F77C: 4E71                     nop
02F77E: 266A0066                 movea.l ($66,A2), A3
02F782: 4A6D0090                 tst.w   ($90,A5)
02F786: 66000032                 bne     $2f7ba
02F78A: 4A2A0001                 tst.b   ($1,A2)
02F78E: 6BFFFFFE5418             bmi     $14ba8; (2+)
02F794: 4EBA0404                 jsr     ($404,PC) ; ($2fb9a)
02F798: 4E71                     nop
02F79A: 66DC                     bne     $2f778
02F79C: 4EB900033002             jsr     $33002.l
02F7A2: 4A2B0018                 tst.b   ($18,A3)
02F7A6: 6600000A                 bne     $2f7b2
02F7AA: 4EB900030C48             jsr     $30c48.l
02F7B0: 60CC                     bra     $2f77e
02F7B2: 4EB90003127E             jsr     $3127e.l
02F7B8: 60C4                     bra     $2f77e
02F7BA: 0C6D00020090             cmpi.w  #$2, ($90,A5)
02F7C0: 620A                     bhi     $2f7cc
02F7C2: 4EBA0346                 jsr     ($346,PC) ; ($2fb0a)
02F7C6: 4E71                     nop
02F7C8: 6000FFB4                 bra     $2f77e
02F7CC: 4EB900033002             jsr     $33002.l
02F7D2: 4EB900033236             jsr     $33236.l
02F7D8: 6000FFA4                 bra     $2f77e

; Code interval begins at 0x02fa86
02FA86: 302A005C                 move.w  ($5c,A2), D0
02FA8A: 322D8114                 move.w  (-$7eec,A5), D1
02FA8E: 02410003                 andi.w  #$3, D1
02FA92: 6606                     bne     $2fa9a
02FA94: 3540000C                 move.w  D0, ($c,A2)
02FA98: 6004                     bra     $2fa9e
02FA9A: 302A000C                 move.w  ($c,A2), D0
02FA9E: 4EB9000170B0             jsr     $170b0.l
02FAA4: 4EB900016F38             jsr     $16f38.l
02FAAA: 4EB9000050F0             jsr     $50f0.l
02FAB0: 4EF900017AA4             jmp     $17aa4.l

; Menselijke speler: lopen, schot, omkeren en idle
; C: logic/recovered_player.c :: powergoal_player_tick
; Contract: coroutine; source SHA256: 3ad8d4fd31e1d7c9c836ffaf38e352a172d82acaac8829f13c055830bc10f740
; Program SHA256: 3e8f8cfb966374c0941b50931986ef3ab346eab99a86c07e055c1386a4e9ed2d
; Entries: 0x014bf0, 0x014c44, 0x014d2e, 0x014e14, 0x015338, 0x0159d4, 0x0159ea, 0x0159f4, 0x017322
; C bewaart een expliciete fase in plaats van de oorspronkelijke coroutine-stack. De variant_to_dispatch stopt bij14ba8/14bf0 om de selectie opnieuw te respecteren. Externe actiebranches worden als originele adressen teruggegeven, niet uitgevoerd.
; Validation: build/pwrgoal/player-control/validation.json [historical attestation only; original execution not repeated]
;

; Code interval begins at 0x001fbe
001FBE: 302DE860                 move.w  (-$17a0,A5), D0
001FC2: 0A409630                 eori.w  #$9630, D0
001FC6: 04406553                 subi.w  #$6553, D0
001FCA: E558                     rol.w   #2, D0
001FCC: 3B40E860                 move.w  D0, (-$17a0,A5)
001FD0: 4E75                     rts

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
014C18: 082A00060001             btst    #$6, ($1,A2)
014C1E: 6724                     beq     $14c44
014C20: 4A2A0061                 tst.b   ($61,A2)
014C24: 671E                     beq     $14c44
014C26: 7000                     moveq   #$0, D0
014C28: 102A0061                 move.b  ($61,A2), D0
014C2C: 426A0060                 clr.w   ($60,A2)
014C30: 5340                     subq.w  #1, D0
014C32: 303B020A                 move.w  ($a,PC,D0.w*2), D0
014C36: 4E71                     nop
014C38: 4E71                     nop
014C3A: 4EFB0002                 jmp     ($2,PC,D0.w)

; Code interval begins at 0x014c44
014C44: 610000CE                 bsr     $14d14
014C48: 610000E4                 bsr     $14d2e
014C4C: 102A0029                 move.b  ($29,A2), D0
014C50: 000000F0                 ori.b   #$f0, D0
014C54: 5200                     addq.b  #1, D0
014C56: 661C                     bne     $14c74
014C58: 4A6A0088                 tst.w   ($88,A2)
014C5C: 67000076                 beq     $14cd4
014C60: 556A0088                 subq.w  #2, ($88,A2)
014C64: 302A0088                 move.w  ($88,A2), D0
014C68: B06A0044                 cmp.w   ($44,A2), D0
014C6C: 6E34                     bgt     $14ca2
014C6E: 426A0088                 clr.w   ($88,A2)
014C72: 602E                     bra     $14ca2
014C74: 082A00060001             btst    #$6, ($1,A2)
014C7A: 6606                     bne     $14c82
014C7C: 322A0040                 move.w  ($40,A2), D1
014C80: 6004                     bra     $14c86
014C82: 322A0042                 move.w  ($42,A2), D1
014C86: B26A0088                 cmp.w   ($88,A2), D1
014C8A: 6F12                     ble     $14c9e
014C8C: 546A0088                 addq.w  #2, ($88,A2)
014C90: 302A0044                 move.w  ($44,A2), D0
014C94: B06A0088                 cmp.w   ($88,A2), D0
014C98: 6308                     bls     $14ca2
014C9A: 35400088                 move.w  D0, ($88,A2)
014C9E: 61000358                 bsr     $14ff8
014CA2: 6100228C                 bsr     $16f30
014CA6: 4A6A0090                 tst.w   ($90,A2)
014CAA: 6618                     bne     $14cc4
014CAC: 102A005F                 move.b  ($5f,A2), D0
014CB0: 902A005D                 sub.b   ($5d,A2), D0
014CB4: 06000088                 addi.b  #-$78, D0
014CB8: 0C000010                 cmpi.b  #$10, D0
014CBC: 62000006                 bhi     $14cc4
014CC0: 60000676                 bra     $15338
014CC4: 302A005C                 move.w  ($5c,A2), D0
014CC8: 4EB9000050F0             jsr     $50f0.l
014CCE: 4EF900017AA4             jmp     $17aa4.l
014CD4: 302A005C                 move.w  ($5c,A2), D0
014CD8: 4EBA23D6                 jsr     ($23d6,PC) ; ($170b0)
014CDC: 4A2A0001                 tst.b   ($1,A2)
014CE0: 6B00082E                 bmi     $15510
014CE4: 0C6A05800072             cmpi.w  #$580, ($72,A2)
014CEA: 6E000824                 bgt     $15510
014CEE: 600008DC                 bra     $155cc

; Code interval begins at 0x014d2e
014D2E: 082A00060001             btst    #$6, ($1,A2)
014D34: 660000DE                 bne     $14e14
014D38: 426A0090                 clr.w   ($90,A2)
014D3C: 426A0094                 clr.w   ($94,A2)
014D40: 082A0004002A             btst    #$4, ($2a,A2)
014D46: 67000DD0                 beq     $15b18
014D4A: 082A0005002A             btst    #$5, ($2a,A2)
014D50: 6640                     bne     $14d92
014D52: 4A6A0078                 tst.w   ($78,A2)
014D56: 6A3C                     bpl     $14d94
014D58: 0C6A0040005C             cmpi.w  #$40, ($5c,A2)
014D5E: 670015C6                 beq     $16326
014D62: 0C6A00C0005C             cmpi.w  #$c0, ($5c,A2)
014D68: 670015C2                 beq     $1632c
014D6C: 0C6A0020005E             cmpi.w  #$20, ($5e,A2)
014D72: 6F00168A                 ble     $163fe
014D76: 0C6A00C0005E             cmpi.w  #$c0, ($5e,A2)
014D7C: 6C001680                 bge     $163fe
014D80: 0C6A0060005E             cmpi.w  #$60, ($5e,A2)
014D86: 6D0A                     blt     $14d92
014D88: 0C6A00A0005E             cmpi.w  #$a0, ($5e,A2)
014D8E: 6F00166E                 ble     $163fe
014D92: 4E75                     rts
014D94: 4A6A005C                 tst.w   ($5c,A2)
014D98: 6708                     beq     $14da2
014D9A: 0C6A0080005C             cmpi.w  #$80, ($5c,A2)
014DA0: 661E                     bne     $14dc0
014DA2: 0C6A01000080             cmpi.w  #$100, ($80,A2)
014DA8: 6E4C                     bgt     $14df6
014DAA: 4EB900001FBE             jsr     $1fbe.l
014DB0: 302DE860                 move.w  (-$17a0,A5), D0
014DB4: 02400001                 andi.w  #$1, D0
014DB8: 67001388                 beq     $16142
014DBC: 6000131E                 bra     $160dc
014DC0: 0C6A0040005C             cmpi.w  #$40, ($5c,A2)
014DC6: 6700155E                 beq     $16326
014DCA: 0C6A00C0005C             cmpi.w  #$c0, ($5c,A2)
014DD0: 6700155A                 beq     $1632c
014DD4: 0C6A0020005E             cmpi.w  #$20, ($5e,A2)
014DDA: 6F28                     ble     $14e04
014DDC: 0C6A00C0005E             cmpi.w  #$c0, ($5e,A2)
014DE2: 6C20                     bge     $14e04
014DE4: 0C6A0060005E             cmpi.w  #$60, ($5e,A2)
014DEA: 6D26                     blt     $14e12
014DEC: 0C6A00A0005E             cmpi.w  #$a0, ($5e,A2)
014DF2: 6F10                     ble     $14e04
014DF4: 4E75                     rts
014DF6: 0C6A01A00080             cmpi.w  #$1a0, ($80,A2)
014DFC: 6E000006                 bgt     $14e04
014E00: 600013B0                 bra     $161b2
014E04: 0C6A02000080             cmpi.w  #$200, ($80,A2)
014E0A: 6F00125E                 ble     $1606a
014E0E: 600015EE                 bra     $163fe
014E12: 4E75                     rts
014E14: 4A2A0094                 tst.b   ($94,A2)
014E18: 6622                     bne     $14e3c
014E1A: 4A2A0090                 tst.b   ($90,A2)
014E1E: 660000F0                 bne     $14f10
014E22: 426A0092                 clr.w   ($92,A2)
014E26: 082A00040029             btst    #$4, ($29,A2)
014E2C: 6708                     beq     $14e36
014E2E: 426A0094                 clr.w   ($94,A2)
014E32: 600000BE                 bra     $14ef2
014E36: 356A005C008A             move.w  ($5c,A2), ($8a,A2)
014E3C: 356A008A005C             move.w  ($8a,A2), ($5c,A2)
014E42: 522A0094                 addq.b  #1, ($94,A2)
014E46: 0C2A00050094             cmpi.b  #$5, ($94,A2)
014E4C: 6E12                     bgt     $14e60
014E4E: 082A0004002B             btst    #$4, ($2b,A2)
014E54: 6602                     bne     $14e58
014E56: 4E75                     rts
014E58: 426A0094                 clr.w   ($94,A2)
014E5C: 60000B76                 bra     $159d4
014E60: 47FA0B6A                 lea     ($b6a,PC) ; ($159cc), A3
014E64: 49FA0C92                 lea     ($c92,PC) ; ($15af8), A4
014E68: 426A00A4                 clr.w   ($a4,A2)
014E6C: 3C1C                     move.w  (A4)+, D6
014E6E: 4CAA000C0006             movem.w ($6,A2), D2-D3
014E74: 357C00080088             move.w  #$8, ($88,A2)
014E7A: 357C00080004             move.w  #$8, ($4,A2)
014E80: 610020AE                 bsr     $16f30
014E84: 3A2A00A4                 move.w  ($a4,A2), D5
014E88: 4EBA24DE                 jsr     ($24de,PC) ; ($17368)
014E8C: 4CAA000C0006             movem.w ($6,A2), D2-D3
014E92: 51CE000A                 dbra    D6, $14e9e
014E96: 506A00A4                 addq.w  #8, ($a4,A2)
014E9A: 3C1C                     move.w  (A4)+, D6
014E9C: 6B38                     bmi     $14ed6
014E9E: 4A2A0092                 tst.b   ($92,A2)
014EA2: 6626                     bne     $14eca
014EA4: 082A0004002B             btst    #$4, ($2b,A2)
014EAA: 670A                     beq     $14eb6
014EAC: 08EA00000092             bset    #$0, ($92,A2)
014EB2: 60000016                 bra     $14eca
014EB6: 0C2A000A0094             cmpi.b  #$a, ($94,A2)
014EBC: 6D08                     blt     $14ec6
014EBE: 08EA00010092             bset    #$1, ($92,A2)
014EC4: 6004                     bra     $14eca
014EC6: 522A0094                 addq.b  #1, ($94,A2)
014ECA: 3F3C0001                 move.w  #$1, -(A7)
014ECE: 4EB80974                 jsr     $974.w
014ED2: 544F                     addq.w  #2, A7
014ED4: 609E                     bra     $14e74
014ED6: 426A0088                 clr.w   ($88,A2)
014EDA: 3F3C0001                 move.w  #$1, -(A7)
014EDE: 4EB80974                 jsr     $974.w
014EE2: 544F                     addq.w  #2, A7
014EE4: 082A00010092             btst    #$1, ($92,A2)
014EEA: 66000B08                 bne     $159f4
014EEE: 60000AFA                 bra     $159ea
014EF2: 4A2A0090                 tst.b   ($90,A2)
014EF6: 6618                     bne     $14f10
014EF8: 426A008E                 clr.w   ($8e,A2)
014EFC: 082A00050029             btst    #$5, ($29,A2)
014F02: 6706                     beq     $14f0a
014F04: 426A0090                 clr.w   ($90,A2)
014F08: 4E75                     rts
014F0A: 356A005C008A             move.w  ($5c,A2), ($8a,A2)
014F10: 356A008A005C             move.w  ($8a,A2), ($5c,A2)
014F16: 522A0090                 addq.b  #1, ($90,A2)
014F1A: 0C2A00050090             cmpi.b  #$5, ($90,A2)
014F20: 6E26                     bgt     $14f48
014F22: 082A0005002B             btst    #$5, ($2b,A2)
014F28: 6602                     bne     $14f2c
014F2A: 4E75                     rts
014F2C: 426A0090                 clr.w   ($90,A2)
014F30: 102A005F                 move.b  ($5f,A2), D0
014F34: 902A005D                 sub.b   ($5d,A2), D0
014F38: 060000A0                 addi.b  #-$60, D0
014F3C: 0C000040                 cmpi.b  #$40, D0
014F40: 63000A1A                 bls     $1595c
014F44: 6000084A                 bra     $15790

; Code interval begins at 0x015338
015338: 426A009E                 clr.w   ($9e,A2)
01533C: 426A0058                 clr.w   ($58,A2)
015340: 356A005E0098             move.w  ($5e,A2), ($98,A2)
015346: 342A005E                 move.w  ($5e,A2), D2
01534A: 47FAFFE6                 lea     (-$1a,PC) ; ($15332), A3
01534E: 426A0088                 clr.w   ($88,A2)
015352: 7E00                     moveq   #$0, D7
015354: 7C02                     moveq   #$2, D6
015356: 4CAA000C0006             movem.w ($6,A2), D2-D3
01535C: 302A0028                 move.w  ($28,A2), D0
015360: 0240000F                 andi.w  #$f, D0
015364: 0C40000F                 cmpi.w  #$f, D0
015368: 6710                     beq     $1537a
01536A: 3200                     move.w  D0, D1
01536C: 49FAF986                 lea     (-$67a,PC) ; ($14cf4), A4
015370: 30340200                 move.w  (A4,D0.w*2), D0
015374: B06A005C                 cmp.w   ($5c,A2), D0
015378: 671A                     beq     $15394
01537A: 4A6A0088                 tst.w   ($88,A2)
01537E: 6742                     beq     $153c2
015380: 556A0088                 subq.w  #2, ($88,A2)
015384: 302A0088                 move.w  ($88,A2), D0
015388: B06A0044                 cmp.w   ($44,A2), D0
01538C: 6E34                     bgt     $153c2
01538E: 426A0088                 clr.w   ($88,A2)
015392: 602E                     bra     $153c2
015394: 082A00060001             btst    #$6, ($1,A2)
01539A: 6606                     bne     $153a2
01539C: 322A0040                 move.w  ($40,A2), D1
0153A0: 6004                     bra     $153a6
0153A2: 322A0042                 move.w  ($42,A2), D1
0153A6: B26A0088                 cmp.w   ($88,A2), D1
0153AA: 6F12                     ble     $153be
0153AC: 546A0088                 addq.w  #2, ($88,A2)
0153B0: 302A0044                 move.w  ($44,A2), D0
0153B4: B06A0088                 cmp.w   ($88,A2), D0
0153B8: 6308                     bls     $153c2
0153BA: 35400088                 move.w  D0, ($88,A2)
0153BE: 6100FC38                 bsr     $14ff8
0153C2: 4A2A009E                 tst.b   ($9e,A2)
0153C6: 6710                     beq     $153d8
0153C8: 48E70310                 movem.l D6-D7/A3, -(A7)
0153CC: 6100F960                 bsr     $14d2e
0153D0: 61001B5E                 bsr     $16f30
0153D4: 4CDF08C0                 movem.l (A7)+, D6-D7/A3
0153D8: 50EA009E                 st      ($9e,A2)
0153DC: 302DFC48                 move.w  (-$3b8,A5), D0
0153E0: 3A330200                 move.w  (A3,D0.w*2), D5
0153E4: DA47                     add.w   D7, D5
0153E6: 4845                     swap    D5
0153E8: 3A2A0020                 move.w  ($20,A2), D5
0153EC: 4845                     swap    D5
0153EE: 302A0098                 move.w  ($98,A2), D0
0153F2: 06000010                 addi.b  #$10, D0
0153F6: EA48                     lsr.w   #5, D0
0153F8: DA40                     add.w   D0, D5
0153FA: 356A00880004             move.w  ($88,A2), ($4,A2)
015400: 4EBA1EE0                 jsr     ($1ee0,PC) ; ($172e2)
015404: 3F3C0001                 move.w  #$1, -(A7)
015408: 4EB80974                 jsr     $974.w
01540C: 544F                     addq.w  #2, A7
01540E: 4CAA000C0006             movem.w ($6,A2), D2-D3
015414: 51CEFF46                 dbra    D6, $1535c
015418: 5047                     addq.w  #8, D7
01541A: 526A0058                 addq.w  #1, ($58,A2)
01541E: 082A00020059             btst    #$2, ($59,A2)
015424: 6606                     bne     $1542c
015426: 7C02                     moveq   #$2, D6
015428: 6000FF32                 bra     $1535c
01542C: 042A00780099             subi.b  #$78, ($99,A2)
015432: 156A0099005F             move.b  ($99,A2), ($5f,A2)
015438: 426A0098                 clr.w   ($98,A2)
01543C: 426A009E                 clr.w   ($9e,A2)
015440: 4E75                     rts

; Code interval begins at 0x0159d4
0159D4: 257C0010003C008A         move.l  #$10003c, ($8a,A2)
0159DC: 357C00080088             move.w  #$8, ($88,A2)
0159E2: 356A005C005E             move.w  ($5c,A2), ($5e,A2)
0159E8: 6036                     bra     $15a20
0159EA: 257C0020003E008A         move.l  #$20003e, ($8a,A2)
0159F2: 6008                     bra     $159fc
0159F4: 257C002E0040008A         move.l  #$2e0040, ($8a,A2)
0159FC: 357C00080088             move.w  #$8, ($88,A2)
015A02: 356A005C005E             move.w  ($5c,A2), ($5e,A2)
015A08: 4A2A0094                 tst.b   ($94,A2)
015A0C: 6706                     beq     $15a14
015A0E: 426A0094                 clr.w   ($94,A2)
015A12: 600C                     bra     $15a20
015A14: 47FAFFB6                 lea     (-$4a,PC) ; ($159cc), A3
015A18: 49FA00DE                 lea     ($de,PC) ; ($15af8), A4
015A1C: 4EBA1904                 jsr     ($1904,PC) ; ($17322)
015A20: 3B7C00110836             move.w  #$11, ($836,A5)
015A26: 08D20005                 bset    #$5, (A2)
015A2A: 4A2D0126                 tst.b   ($126,A5)
015A2E: 6608                     bne     $15a38
015A30: 082A00060001             btst    #$6, ($1,A2)
015A36: 6704                     beq     $15a3c
015A38: 6100001A                 bsr     $15a54
015A3C: 47FAFF86                 lea     (-$7a,PC) ; ($159c4), A3
015A40: 49FA00C0                 lea     ($c0,PC) ; ($15b02), A4
015A44: 4EBA18DC                 jsr     ($18dc,PC) ; ($17322)
015A48: 08920005                 bclr    #$5, (A2)
015A4C: 426A0092                 clr.w   ($92,A2)
015A50: 6000F156                 bra     $14ba8

; Code interval begins at 0x017322
017322: 426A00A4                 clr.w   ($a4,A2)
017326: 3C1C                     move.w  (A4)+, D6
017328: 4CAA000C0006             movem.w ($6,A2), D2-D3
01732E: 302A0088                 move.w  ($88,A2), D0
017332: 6A06                     bpl     $1733a
017334: 4440                     neg.w   D0
017336: 35400004                 move.w  D0, ($4,A2)
01733A: 6100FBF4                 bsr     $16f30
01733E: 3A2A00A4                 move.w  ($a4,A2), D5
017342: 4EBA0024                 jsr     ($24,PC) ; ($17368)
017346: 3F3C0001                 move.w  #$1, -(A7)
01734A: 4EB80974                 jsr     $974.w
01734E: 544F                     addq.w  #2, A7
017350: 4CAA000C0006             movem.w ($6,A2), D2-D3
017356: 51CEFFD6                 dbra    D6, $1732e
01735A: 506A00A4                 addq.w  #8, ($a4,A2)
01735E: 3C1C                     move.w  (A4)+, D6
017360: 6ACC                     bpl     $1732e
017362: 426A0088                 clr.w   ($88,A2)
017366: 4E75                     rts

; ROM DATA 0x014c3e..0x014c44 exclusive: Drie relatieve actiedoelen
; SHA256 71a62c64d01fa10a4a8b244027d0a5a10f29f9a46d938ae14592070596009003
014C3E: 1090118612D2                     dc.w $1090, $1186, $12D2

; ROM DATA 0x014cf4..0x014d14 exclusive: Richtingstabel
; SHA256 efe200207db137ea25895fc4f517018dedce6122a3ac44eb29713a6e89699c01
014CF4: 0000000000000000000000A000600080 dc.w $0000, $0000, $0000, $0000, $0000, $00A0, $0060, $0080
014D04: 000000E000200000000000C000400000 dc.w $0000, $00E0, $0020, $0000, $0000, $00C0, $0040, $0000

; ROM DATA 0x015af8..0x015b02 exclusive: Voorbereidingsduur, inclusief terminator
; SHA256 12ad2ca8ef982190332966e807319670793878e27f323295320dd4226dbffb61
015AF8: 0001000100010002FFFF             dc.w $0001, $0001, $0001, $0002, $FFFF

; ROM DATA 0x015b02..0x015b10 exclusive: Uitzwaaiduur, inclusief terminator
; SHA256 2cec9272bd4d4d4ce6176af0b5e190a84b362114fbf77eb015a9c35c371a3756
015B02: 000200060004000400040004FFFF     dc.w $0002, $0006, $0004, $0004, $0004, $0004, $FFFF

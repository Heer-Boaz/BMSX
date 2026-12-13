; Original state4 rule branch, corner selection and real callback handoff
; C: logic/recovered_restart.c :: powergoal_restart_match_tick
; Contract: coroutine; source SHA256: 20f2b00dc1cee3262e176377d277bfb941cc17c57a5e7d463bacbb63c4934093
; Program SHA256: 3e8f8cfb966374c0941b50931986ef3ab346eab99a86c07e055c1386a4e9ed2d
; Entries: 0x00557c, 0x00d160
; A5=410000. D7 preserves original packed ballXY while announcement8276 yields. Corner branch depends separately on ball lowbyte bit5 and highbyte bit6 XOR signed ballX. A1 retains the ten-player pool; D2/D3 retain cornerXY across the first yield. A0 retains selected actor across30 ticks and busy/height waits. Native state stores these values. The actual b8a carry is ignored atd340; no fabricated callback retry or official readiness gate is added. Exit is JMPb18. Other rules and the rare effect sequence remain explicit original continuations.
; Validation: build/pwrgoal/restart/validation.json [historical attestation only; original execution not repeated]
;

; Code interval begins at 0x00557c
00557C: 302D0090                 move.w  ($90,A5), D0
005580: 0C400008                 cmpi.w  #$8, D0
005584: 6C06                     bge     $558c
005586: 4EFB0521FFD4             jmp     ([-$2c,PC,D0.w*4])
00558C: 4EF80B18                 jmp     $b18.w

; Code interval begins at 0x00826c
00826C: 3F3C0001                 move.w  #$1, -(A7)
008270: 4EB80974                 jsr     $974.w
008274: 544F                     addq.w  #2, A7
008276: 4A6D0162                 tst.w   ($162,A5)
00827A: 66F0                     bne     $826c
00827C: 4E75                     rts

; Code interval begins at 0x00d15c
00D15C: 4EF80B18                 jmp     $b18.w
00D160: E8ED00423B49             bftst   ($3b49,A5) {1:2}; (2+)
00D166: 67F4                     beq     $d15c
00D168: 426D06D6                 clr.w   ($6d6,A5)
00D16C: 4EBA02CA                 jsr     ($2ca,PC) ; ($d438)
00D170: 51ED033B                 sf      ($33b,A5)
00D174: 50ED015E                 st      ($15e,A5)
00D178: 50ED015D                 st      ($15d,A5)
00D17C: 246D1B8A                 movea.l ($1b8a,A5), A2
00D180: 4EB90002B288             jsr     $2b288.l
00D186: 08ED00033B48             bset    #$3, ($3b48,A5)
00D18C: 2E2D3B4E                 move.l  ($3b4e,A5), D7
00D190: 4EB900008276             jsr     $8276.l
00D196: 526D06DC                 addq.w  #1, ($6dc,A5)
00D19A: 4A2D011D                 tst.b   ($11d,A5)
00D19E: 6A58                     bpl     $d1f8
00D1A0: 0C6D002806DC             cmpi.w  #$28, ($6dc,A5)
00D1A6: 65000046                 bcs     $d1ee
00D1AA: 302DE860                 move.w  (-$17a0,A5), D0
00D1AE: 02400003                 andi.w  #$3, D0
00D1B2: 6600003A                 bne     $d1ee

; Code interval begins at 0x00d1ee
00D1EE: 2B6D014C06E6             move.l  ($14c,A5), ($6e6,A5)
00D1F4: 426D06EA                 clr.w   ($6ea,A5)
00D1F8: 2B4706E6                 move.l  D7, ($6e6,A5)
00D1FC: 082D00053B49             btst    #$5, ($3b49,A5)
00D202: 6700015A                 beq     $d35e
00D206: 082D00063B48             btst    #$6, ($3b48,A5)
00D20C: 56C0                     sne     D0
00D20E: 122D06E6                 move.b  ($6e6,A5), D1
00D212: B101                     eor.b   D0, D1
00D214: 6A000092                 bpl     $d2a8

; Code interval begins at 0x00d2a8
00D2A8: 3B7C000106D6             move.w  #$1, ($6d6,A5)
00D2AE: 426D077A                 clr.w   ($77a,A5)
00D2B2: 45ED23C8                 lea     ($23c8,A5), A2
00D2B6: 4A00                     tst.b   D0
00D2B8: 6604                     bne     $d2be
00D2BA: 45ED2EC8                 lea     ($2ec8,A5), A2
00D2BE: 527201620066000E         addq.w  #1, ([$66,A2],$e)
00D2C6: 343C1BC0                 move.w  #$1bc0, D2
00D2CA: 4A2D06E6                 tst.b   ($6e6,A5)
00D2CE: 6A06                     bpl     $d2d6
00D2D0: 4442                     neg.w   D2
00D2D2: 526D077A                 addq.w  #1, ($77a,A5)
00D2D6: 3B4206E6                 move.w  D2, ($6e6,A5)
00D2DA: 0C6D100006E8             cmpi.w  #$1000, ($6e8,A5)
00D2E0: 6F06                     ble     $d2e8
00D2E2: 363C1D40                 move.w  #$1d40, D3
00D2E6: 6008                     bra     $d2f0
00D2E8: 363C02C0                 move.w  #$2c0, D3
00D2EC: 546D077A                 addq.w  #2, ($77a,A5)
00D2F0: 3B4306E8                 move.w  D3, ($6e8,A5)
00D2F4: 43D2                     lea     (A2), A1
00D2F6: 3F3C0001                 move.w  #$1, -(A7)
00D2FA: 4EB80974                 jsr     $974.w
00D2FE: 544F                     addq.w  #2, A7
00D300: 4EB85070                 jsr     $5070.w
00D304: 6FF0                     ble     $d2f6
00D306: 2B4806D8                 move.l  A0, ($6d8,A5)
00D30A: 3F3C0071                 move.w  #$71, -(A7)
00D30E: 4EB81886                 jsr     $1886.w
00D312: 548F                     addq.l  #2, A7
00D314: 3F3C001E                 move.w  #$1e, -(A7)
00D318: 4EB80974                 jsr     $974.w
00D31C: 544F                     addq.w  #2, A7
00D31E: 2B48012A                 move.l  A0, ($12a,A5)
00D322: 08ED0007013E             bset    #$7, ($13e,A5)
00D328: 4EBA00D6                 jsr     ($d6,PC) ; ($d400)
00D32C: 08E80000003D             bset    #$0, ($3d,A0)
00D332: 317C0005003E             move.w  #$5, ($3e,A0)
00D338: 3F280022                 move.w  ($22,A0), -(A7)
00D33C: 4EB80B8A                 jsr     $b8a.w
00D340: 544F                     addq.w  #2, A7
00D342: 08ED00013AC8             bset    #$1, ($3ac8,A5)
00D348: 3F3C0024                 move.w  #$24, -(A7)
00D34C: 4EB80B8A                 jsr     $b8a.w
00D350: 544F                     addq.w  #2, A7
00D352: 4EF80B18                 jmp     $b18.w

; Code interval begins at 0x00d3f6
00D3F6: 3F3C0001                 move.w  #$1, -(A7)
00D3FA: 4EB80974                 jsr     $974.w
00D3FE: 544F                     addq.w  #2, A7
00D400: 4A10                     tst.b   (A0)
00D402: 6BF2                     bmi     $d3f6
00D404: 4A68000A                 tst.w   ($a,A0)
00D408: 6EEC                     bgt     $d3f6
00D40A: 4E75                     rts

; Code interval begins at 0x00d438
00D438: 082D0004F7B5             btst    #$4, (-$84b,A5)
00D43E: 670A                     beq     $d44a
00D440: 3F3C00A8                 move.w  #$a8, -(A7)
00D444: 4EB81886                 jsr     $1886.w
00D448: 548F                     addq.l  #2, A7
00D44A: 4E75                     rts

; ROM DATA 0x00555c..0x00557c exclusive: Eight match-state task pointers; state4 selectsd160
; SHA256 a4df2de55983cac2dcddf9a3a93b315f5eb6ab69ac0d66accb679b513dad51fe
00555C: 00000B180000C8580000C9CA0000CDF0 dc.l $00000B18, $0000C858, $0000C9CA, $0000CDF0
00556C: 0000D1600000D3F20000B0DC0001131A dc.l $0000D160, $0000D3F2, $0000B0DC, $0001131A

; Versnellen, afremmen en Button3-snelheid
; C: logic/recovered_player.c :: powergoal_update_player_speed
; Contract: reconstructed; source SHA256: 3ad8d4fd31e1d7c9c836ffaf38e352a172d82acaac8829f13c055830bc10f740
; Program SHA256: 3e8f8cfb966374c0941b50931986ef3ab346eab99a86c07e055c1386a4e9ed2d
; Entries: 0x014c4c, 0x014ff8
; 
; Validation: build/pwrgoal/player-control/validation.json [historical attestation only; original execution not repeated]
;

; Code interval begins at 0x014c4c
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

; Code interval begins at 0x014ff8
014FF8: 4A6A006E                 tst.w   ($6e,A2)
014FFC: 6A02                     bpl     $15000
014FFE: 4E75                     rts
015000: 302A006E                 move.w  ($6e,A2), D0
015004: 0C75000503201FF6         cmpi.w  #$5, ($1ff6,A5,D0.w*2)
01500C: 670A                     beq     $15018
01500E: 082D0003F7B5             btst    #$3, (-$84b,A5)
015014: 6702                     beq     $15018
015016: 4E75                     rts
015018: 102A0029                 move.b  ($29,A2), D0
01501C: 000000F0                 ori.b   #$f0, D0
015020: 5200                     addq.b  #1, D0
015022: 6602                     bne     $15026
015024: 4E75                     rts
015026: 082A00060001             btst    #$6, ($1,A2)
01502C: 6606                     bne     $15034
01502E: 302A0040                 move.w  ($40,A2), D0
015032: 6004                     bra     $15038
015034: 302A0042                 move.w  ($42,A2), D0
015038: 082A0006002A             btst    #$6, ($2a,A2)
01503E: 6640                     bne     $15080
015040: 4A6A0062                 tst.w   ($62,A2)
015044: 673A                     beq     $15080
015046: 536A0062                 subq.w  #1, ($62,A2)
01504A: 066A00080088             addi.w  #$8, ($88,A2)
015050: 48E78000                 movem.l D0, -(A7)
015054: 7000                     moveq   #$0, D0
015056: 4CAA001C0006             movem.w ($6,A2), D2-D4
01505C: 4EB9000052BE             jsr     $52be.l
015062: 6606                     bne     $1506a
015064: 316A005C000A             move.w  ($5c,A2), ($a,A0)
01506A: 4CDF0001                 movem.l (A7)+, D0
01506E: 0640000C                 addi.w  #$c, D0
015072: B06A0088                 cmp.w   ($88,A2), D0
015076: 6D02                     blt     $1507a
015078: 4E75                     rts
01507A: 35400088                 move.w  D0, ($88,A2)
01507E: 4E75                     rts
015080: B06A0088                 cmp.w   ($88,A2), D0
015084: 6C04                     bge     $1508a
015086: 536A0088                 subq.w  #1, ($88,A2)
01508A: 4E75                     rts

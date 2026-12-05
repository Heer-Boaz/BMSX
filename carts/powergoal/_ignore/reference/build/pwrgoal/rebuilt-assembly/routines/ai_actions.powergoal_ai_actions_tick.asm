; powergoal_ai_actions_tick
; C: logic/recovered_ai_actions.c :: powergoal_ai_actions_tick
; Contract: reconstructed; source SHA256: 336493a703ace525cebf418d1e03fef4f8cf66ce2a812106230509f8dba14e26
; Program SHA256: 3e8f8cfb966374c0941b50931986ef3ab346eab99a86c07e055c1386a4e9ed2d
; Entries: 0x015442, 0x015790, 0x0157a6, 0x0157b0, 0x0157b8, 0x0159d4, 0x0159ea, 0x0159f4
; 
; Validation: build/pwrgoal/ai-actions/validation.json [historical attestation only; original execution not repeated]
;

; Code interval begins at 0x015442
015442: 356A005E0098             move.w  ($5e,A2), ($98,A2)
015448: 356A005E005C             move.w  ($5e,A2), ($5c,A2)
01544E: 042A0080005D             subi.b  #-$80, ($5d,A2)
015454: 47FAFEDC                 lea     (-$124,PC) ; ($15332), A3
015458: 426A0088                 clr.w   ($88,A2)
01545C: 426A0058                 clr.w   ($58,A2)
015460: 7E00                     moveq   #$0, D7
015462: 7C02                     moveq   #$2, D6
015464: 4CAA000C0006             movem.w ($6,A2), D2-D3
01546A: 082A00060001             btst    #$6, ($1,A2)
015470: 6606                     bne     $15478
015472: 302A0040                 move.w  ($40,A2), D0
015476: 6004                     bra     $1547c
015478: 302A0042                 move.w  ($42,A2), D0
01547C: B06A0088                 cmp.w   ($88,A2), D0
015480: 6F12                     ble     $15494
015482: 546A0088                 addq.w  #2, ($88,A2)
015486: 302A0044                 move.w  ($44,A2), D0
01548A: B06A0088                 cmp.w   ($88,A2), D0
01548E: 6304                     bls     $15494
015490: 35400088                 move.w  D0, ($88,A2)
015494: 48E70310                 movem.l D6-D7/A3, -(A7)
015498: 61001A96                 bsr     $16f30
01549C: 4CDF08C0                 movem.l (A7)+, D6-D7/A3
0154A0: 302DFC48                 move.w  (-$3b8,A5), D0
0154A4: 3A330200                 move.w  (A3,D0.w*2), D5
0154A8: DA47                     add.w   D7, D5
0154AA: 4845                     swap    D5
0154AC: 3A2A0020                 move.w  ($20,A2), D5
0154B0: 4845                     swap    D5
0154B2: 302A0098                 move.w  ($98,A2), D0
0154B6: 06000010                 addi.b  #$10, D0
0154BA: EA48                     lsr.w   #5, D0
0154BC: DA40                     add.w   D0, D5
0154BE: 4EBA1E22                 jsr     ($1e22,PC) ; ($172e2)
0154C2: 3F3C0001                 move.w  #$1, -(A7)
0154C6: 4EB80974                 jsr     $974.w
0154CA: 544F                     addq.w  #2, A7
0154CC: 4CAA000C0006             movem.w ($6,A2), D2-D3
0154D2: 51CEFF96                 dbra    D6, $1546a
0154D6: 5047                     addq.w  #8, D7
0154D8: 526A0058                 addq.w  #1, ($58,A2)
0154DC: 082A00020059             btst    #$2, ($59,A2)
0154E2: 6604                     bne     $154e8
0154E4: 7C02                     moveq   #$2, D6
0154E6: 6082                     bra     $1546a
0154E8: 042A00800099             subi.b  #-$80, ($99,A2)
0154EE: 156A0099005F             move.b  ($99,A2), ($5f,A2)
0154F4: 356A005E005C             move.w  ($5e,A2), ($5c,A2)
0154FA: 426A0098                 clr.w   ($98,A2)
0154FE: 4E75                     rts

; Code interval begins at 0x015790
015790: 257C001E0400008A         move.l  #$1e0400, ($8a,A2)
015798: 357C00080088             move.w  #$8, ($88,A2)
01579E: 356A005C005E             move.w  ($5c,A2), ($5e,A2)
0157A4: 6036                     bra     $157dc
0157A6: 257C00230900008A         move.l  #$230900, ($8a,A2)
0157AE: 6008                     bra     $157b8
0157B0: 257C00260E00008A         move.l  #$260e00, ($8a,A2)
0157B8: 357C00080088             move.w  #$8, ($88,A2)
0157BE: 356A005C005E             move.w  ($5c,A2), ($5e,A2)
0157C4: 4A2A0090                 tst.b   ($90,A2)
0157C8: 6706                     beq     $157d0
0157CA: 426A0090                 clr.w   ($90,A2)
0157CE: 600C                     bra     $157dc
0157D0: 47FAFFB6                 lea     (-$4a,PC) ; ($15788), A3
0157D4: 49FAF804                 lea     (-$7fc,PC) ; ($14fda), A4
0157D8: 4EBA1B48                 jsr     ($1b48,PC) ; ($17322)
0157DC: 3B7C00110836             move.w  #$11, ($836,A5)
0157E2: 08D20005                 bset    #$5, (A2)
0157E6: 4A2D0126                 tst.b   ($126,A5)
0157EA: 660A                     bne     $157f6
0157EC: 082A00060001             btst    #$6, ($1,A2)
0157F2: 6700007A                 beq     $1586e
0157F6: 302A006E                 move.w  ($6e,A2), D0
0157FA: 49F503201FF6             lea     ($1ff6,A5,D0.w*2), A4
015800: 4EBA0084                 jsr     ($84,PC) ; ($15886)
015804: 082A0001008E             btst    #$1, ($8e,A2)
01580A: 67000062                 beq     $1586e
01580E: 322A005E                 move.w  ($5e,A2), D1
015812: 06010010                 addi.b  #$10, D1
015816: EA49                     lsr.w   #5, D1
015818: 47F900015780             lea     $15780.l, A3
01581E: 3A01                     move.w  D1, D5
015820: 61001966                 bsr     $17188
015824: 3F3C0001                 move.w  #$1, -(A7)
015828: 4EB80974                 jsr     $974.w
01582C: 544F                     addq.w  #2, A7
01582E: 0C6A0B00008C             cmpi.w  #$b00, ($8c,A2)
015834: 6D38                     blt     $1586e
015836: 082D0003F7B5             btst    #$3, (-$84b,A5)
01583C: 6724                     beq     $15862
01583E: 0C540001                 cmpi.w  #$1, (A4)
015842: 660C                     bne     $15850
015844: 4EB90000AEF6             jsr     $aef6.l
01584A: 6622                     bne     $1586e
01584C: 4254                     clr.w   (A4)
01584E: 601E                     bra     $1586e
015850: 0C540002                 cmpi.w  #$2, (A4)
015854: 660C                     bne     $15862
015856: 4EB90000AEFE             jsr     $aefe.l
01585C: 6610                     bne     $1586e
01585E: 4254                     clr.w   (A4)
015860: 600C                     bra     $1586e
015862: 4A2A00A3                 tst.b   ($a3,A2)
015866: 6606                     bne     $1586e
015868: 4EB90000AF12             jsr     $af12.l
01586E: 47FAFF10                 lea     (-$f0,PC) ; ($15780), A3
015872: 49FA00D0                 lea     ($d0,PC) ; ($15944), A4
015876: 4EBA1AAA                 jsr     ($1aaa,PC) ; ($17322)
01587A: 08920005                 bclr    #$5, (A2)
01587E: 426A008E                 clr.w   ($8e,A2)
015882: 6000F324                 bra     $14ba8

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

; ROM DATA 0x015332..0x015338 exclusive: AI turn graphic bases at three original LOD values
; SHA256 612c9be2016a14f1b016a14c0e4daeb1bf586d35ce5da654b6470a2b567586b6
015332: 0BD414DC14DC                     dc.b $0B, $D4, $14, $DC, $14, $DC

; ROM DATA 0x015780..0x015788 exclusive: Pass follow-through graphic bases at four original LOD values
; SHA256 18d3c57411e0492be343864aad0a5574a16a12275409176df3600da822b836c7
015780: 0A340DBA12D91948                 dc.b $0A, $34, $0D, $BA, $12, $D9, $19, $48

; ROM DATA 0x015788..0x015790 exclusive: Pass preparation graphic bases at four original LOD values
; SHA256 e49778a7209b53b27fd90112ffc1297a35f2a9afbaed3e34075ae0422b11e14e
015788: 09DC0D62128118F0                 dc.b $09, $DC, $0D, $62, $12, $81, $18, $F0

; ROM DATA 0x014fda..0x014fe4 exclusive: Pass preparation DBRA counts and negative terminator
; SHA256 0307f033bf8e39254f8b18df374ea61a18d94dda713560741bd36bdc05748bdc
014FDA: 0001000000000002FFFF             dc.b $00, $01, $00, $00, $00, $00, $00, $02, $FF, $FF

; ROM DATA 0x015944..0x015954 exclusive: Pass follow-through DBRA counts and negative terminator
; SHA256 9631a299aef908b841fa34d9a652792a9b8a80f6162980278c72939a1d3e14a3
015944: 0002000200040002000200020002FFFF dc.b $00, $02, $00, $02, $00, $04, $00, $02, $00, $02, $00, $02, $00, $02, $FF, $FF

; ROM DATA 0x0159c4..0x0159cc exclusive: Ground follow-through graphic bases
; SHA256 afd7aafb8d0e0ad4b4b0bd474e786dc914b52d754797ccdc655cafa60e2d6352
0159C4: 0B360E62140919F8                 dc.b $0B, $36, $0E, $62, $14, $09, $19, $F8

; ROM DATA 0x0159cc..0x0159d4 exclusive: Ground preparation graphic bases
; SHA256 36020688cc8a5bdd9042e5d5051dafc79bd99a91b3ac2b53a400655a5016178c
0159CC: 0B160E4213E919D8                 dc.b $0B, $16, $0E, $42, $13, $E9, $19, $D8

; ROM DATA 0x015af8..0x015b02 exclusive: Ground preparation DBRA counts and negative terminator
; SHA256 12ad2ca8ef982190332966e807319670793878e27f323295320dd4226dbffb61
015AF8: 0001000100010002FFFF             dc.b $00, $01, $00, $01, $00, $01, $00, $02, $FF, $FF

; ROM DATA 0x015b02..0x015b10 exclusive: Ground follow-through DBRA counts and negative terminator
; SHA256 2cec9272bd4d4d4ce6176af0b5e190a84b362114fbf77eb015a9c35c371a3756
015B02: 000200060004000400040004FFFF     dc.b $00, $02, $00, $06, $00, $04, $00, $04, $00, $04, $00, $04, $FF, $FF

; Hoge bal benaderen, werkelijk vangen en via exacte RTS naar vasthouden
; C: logic/recovered_keeper.c :: powergoal_keeper_continue
; Contract: partial; source SHA256: b9b299f47393b81cebb027d62a198fb2f8cb8850df856cbfa2a0b32834f878aa
; Program SHA256: 3e8f8cfb966374c0941b50931986ef3ab346eab99a86c07e055c1386a4e9ed2d
; Entries: 0x01c1ae, 0x01e364, 0x01e384, 0x01e3f6, 0x01e40c, 0x01e42a, 0x01e48c, 0x01e4a8, 0x01e4c0, 0x01e516, 0x01e520, 0x01e5ac, 0x01e5f6
; M11-scope van de bestaande keepercoroutine. De lofted caller1c130..1c1bc is afzonderlijk gevalideerd in keeper/lofted-caller-validation.json. Zijn werkelijke13-request1c1ae en RTS naar1bed0 zijn hier bovendien natuurlijk vastgelegd.1e364 wist actorflags5/7 en houdt mode2 op de echte1ec66-grens. Andere modes selecteren body volgens context2/LOD, roepen228e2 vóór213aa-contact en voeren de daadwerkelijke bezit/stop/matchguards uit. Geen bezit: geometrie4ea8 naar context6/8; unsigned distance<64 zet context2=1 en reset elke keer de animatie, anders23448-beweging met actor40 zonder veldbegrenzing. Claim: originele2b22a, taskstop1f en5514 matchstate5/wake21, daarna RTS met1e520. Matchconflict tekent een tweede standingbody, wist bezit en vraagt state1 met echte RTS.1e520 geeft sound6e, kiest21f24/21f2c en226f0, keert balhoek om met ADD.B en start teller30.1e5ac verlaagt vóór tekenen, hangt bal op actorXY/Z+100, draait lage facingbyte via1fa78 en roept22a2e-overlay vóór228e2-body.29 tekenintervallen worden gevolgd door een tekenloze RTS met de gewone pointer1e60a. Held-init begint pas bij de volgende originele dispatch. Geen extra schedulerreset, shadow, effect of beweging in de opvanglus.
; Validation: build/pwrgoal/keeper-approach/validation.json [historical attestation only; original execution not repeated]
;

; Code interval begins at 0x01c1ae
01C1AE: 357C000D00E2             move.w  #$d, ($e2,A2)
01C1B4: 257C0001C1BE00DE         move.l  #$1c1be, ($de,A2)
01C1BC: 4E75                     rts

; Code interval begins at 0x01e364
01E364: 08920005                 bclr    #$5, (A2)
01E368: 08920007                 bclr    #$7, (A2)
01E36C: 0C2E00020003             cmpi.b  #$2, ($3,A6)
01E372: 670008F2                 beq     $1ec66
01E376: 357CFFFF0058             move.w  #$ffff, ($58,A2)
01E37C: 426A005A                 clr.w   ($5a,A2)
01E380: 422E0002                 clr.b   ($2,A6)
01E384: 4A2E0002                 tst.b   ($2,A6)
01E388: 672C                     beq     $1e3b6
01E38A: 4A6DFC48                 tst.w   (-$3b8,A5)
01E38E: 660A                     bne     $1e39a
01E390: 257C0002189400E6         move.l  #$21894, ($e6,A2)
01E398: 601A                     bra     $1e3b4
01E39A: 0C6D0001FC48             cmpi.w  #$1, (-$3b8,A5)
01E3A0: 660A                     bne     $1e3ac
01E3A2: 257C0002189C00E6         move.l  #$2189c, ($e6,A2)
01E3AA: 6008                     bra     $1e3b4
01E3AC: 257C000218A400E6         move.l  #$218a4, ($e6,A2)
01E3B4: 602A                     bra     $1e3e0
01E3B6: 4A6DFC48                 tst.w   (-$3b8,A5)
01E3BA: 660A                     bne     $1e3c6
01E3BC: 257C0002193000E6         move.l  #$21930, ($e6,A2)
01E3C4: 601A                     bra     $1e3e0
01E3C6: 0C6D0001FC48             cmpi.w  #$1, (-$3b8,A5)
01E3CC: 660A                     bne     $1e3d8
01E3CE: 257C0002195C00E6         move.l  #$2195c, ($e6,A2)
01E3D6: 6008                     bra     $1e3e0
01E3D8: 257C0002198800E6         move.l  #$21988, ($e6,A2)
01E3E0: 4EBA4500                 jsr     ($4500,PC) ; ($228e2)
01E3E4: 4EBA2FC4                 jsr     ($2fc4,PC) ; ($213aa)
01E3E8: 6A0C                     bpl     $1e3f6
01E3EA: 4EB90002B22A             jsr     $2b22a.l
01E3F0: 1B7C00FF015D             move.b  #$ff, ($15d,A5)
01E3F6: 4A2E0035                 tst.b   ($35,A6)
01E3FA: 6710                     beq     $1e40c
01E3FC: 357C000700E2             move.w  #$7, ($e2,A2)
01E402: 257C0001E40C00DE         move.l  #$1e40c, ($de,A2)
01E40A: 4E75                     rts
01E40C: 082D00073B48             btst    #$7, ($3b48,A5)
01E412: 6616                     bne     $1e42a
01E414: 4A6D3B6A                 tst.w   ($3b6a,A5)
01E418: 6610                     bne     $1e42a
01E41A: 357C000100E2             move.w  #$1, ($e2,A2)
01E420: 257C0001E42A00DE         move.l  #$1e42a, ($de,A2)
01E428: 4E75                     rts
01E42A: 082A00060001             btst    #$6, ($1,A2)
01E430: 6776                     beq     $1e4a8
01E432: 4A6D0090                 tst.w   ($90,A5)
01E436: 6754                     beq     $1e48c
01E438: 357CFFFF0058             move.w  #$ffff, ($58,A2)
01E43E: 426A005A                 clr.w   ($5a,A2)
01E442: 4A6DFC48                 tst.w   (-$3b8,A5)
01E446: 660A                     bne     $1e452
01E448: 257C000218AC00E6         move.l  #$218ac, ($e6,A2)
01E450: 601A                     bra     $1e46c
01E452: 0C6D0001FC48             cmpi.w  #$1, (-$3b8,A5)
01E458: 660A                     bne     $1e464
01E45A: 257C000218BC00E6         move.l  #$218bc, ($e6,A2)
01E462: 6008                     bra     $1e46c
01E464: 257C000218CC00E6         move.l  #$218cc, ($e6,A2)
01E46C: 4EBA4474                 jsr     ($4474,PC) ; ($228e2)
01E470: 08AA00060001             bclr    #$6, ($1,A2)
01E476: 08AD00073B48             bclr    #$7, ($3b48,A5)
01E47C: 357C000100E2             move.w  #$1, ($e2,A2)
01E482: 257C0001E48C00DE         move.l  #$1e48c, ($de,A2)
01E48A: 4E75                     rts
01E48C: 3F3C001F                 move.w  #$1f, -(A7)
01E490: 4EB809E4                 jsr     $9e4.w
01E494: 544F                     addq.w  #2, A7
01E496: 303C0005                 move.w  #$5, D0
01E49A: 4EB85514                 jsr     $5514.w
01E49E: 257C0001E52000DE         move.l  #$1e520, ($de,A2)
01E4A6: 4E75                     rts
01E4A8: 082D00073B48             btst    #$7, ($3b48,A5)
01E4AE: 6710                     beq     $1e4c0
01E4B0: 357C000100E2             move.w  #$1, ($e2,A2)
01E4B6: 257C0001E4C000DE         move.l  #$1e4c0, ($de,A2)
01E4BE: 4E75                     rts
01E4C0: 3D6A0070000A             move.w  ($70,A2), ($a,A6)
01E4C6: 4CAE00030006             movem.w ($6,A6), D0-D1
01E4CC: 906A0006                 sub.w   ($6,A2), D0
01E4D0: 926A0008                 sub.w   ($8,A2), D1
01E4D4: 4EB84EA8                 jsr     $4ea8.w
01E4D8: 0C410040                 cmpi.w  #$40, D1
01E4DC: 6420                     bcc     $1e4fe
01E4DE: 1D7C00010002             move.b  #$1, ($2,A6)
01E4E4: 357CFFFF0058             move.w  #$ffff, ($58,A2)
01E4EA: 426A005A                 clr.w   ($5a,A2)
01E4EE: 322A0070                 move.w  ($70,A2), D1
01E4F2: 06010010                 addi.b  #$10, D1
01E4F6: EA49                     lsr.w   #5, D1
01E4F8: 354100EC                 move.w  D1, ($ec,A2)
01E4FC: 6018                     bra     $1e516
01E4FE: 3540005E                 move.w  D0, ($5e,A2)
01E502: 3200                     move.w  D0, D1
01E504: 06010010                 addi.b  #$10, D1
01E508: EA49                     lsr.w   #5, D1
01E50A: 354100EC                 move.w  D1, ($ec,A2)
01E50E: 322A0040                 move.w  ($40,A2), D1
01E512: 4EBA4F34                 jsr     ($4f34,PC) ; ($23448)
01E516: 257C0001E38400DE         move.l  #$1e384, ($de,A2)
01E51E: 4E75                     rts
01E520: 426A0004                 clr.w   ($4,A2)
01E524: 3F3C006E                 move.w  #$6e, -(A7)
01E528: 4EB81886                 jsr     $1886.w
01E52C: 548F                     addq.l  #2, A7
01E52E: 3D7C001E0012             move.w  #$1e, ($12,A6)
01E534: 357CFFFF0058             move.w  #$ffff, ($58,A2)
01E53A: 426A005A                 clr.w   ($5a,A2)
01E53E: 4A6DFC48                 tst.w   (-$3b8,A5)
01E542: 660A                     bne     $1e54e
01E544: 257C00021F2400E6         move.l  #$21f24, ($e6,A2)
01E54C: 601A                     bra     $1e568
01E54E: 0C6D0001FC48             cmpi.w  #$1, (-$3b8,A5)
01E554: 660A                     bne     $1e560
01E556: 257C00021F2C00E6         move.l  #$21f2c, ($e6,A2)
01E55E: 6008                     bra     $1e568
01E560: 257C00021F2C00E6         move.l  #$21f2c, ($e6,A2)
01E568: 4A6DFC48                 tst.w   (-$3b8,A5)
01E56C: 660A                     bne     $1e578
01E56E: 257C000226F000F6         move.l  #$226f0, ($f6,A2)
01E576: 601A                     bra     $1e592
01E578: 0C6D0001FC48             cmpi.w  #$1, (-$3b8,A5)
01E57E: 660A                     bne     $1e58a
01E580: 257C000226F000F6         move.l  #$226f0, ($f6,A2)
01E588: 6008                     bra     $1e592
01E58A: 257C000226F000F6         move.l  #$226f0, ($f6,A2)
01E592: 302D3B68                 move.w  ($3b68,A5), D0
01E596: 06000080                 addi.b  #-$80, D0
01E59A: 3540005E                 move.w  D0, ($5e,A2)
01E59E: 3B403B68                 move.w  D0, ($3b68,A5)
01E5A2: 06000010                 addi.b  #$10, D0
01E5A6: EA48                     lsr.w   #5, D0
01E5A8: 354000EC                 move.w  D0, ($ec,A2)
01E5AC: 046E00010012             subi.w  #$1, ($12,A6)
01E5B2: 67000042                 beq     $1e5f6
01E5B6: 426D3B6A                 clr.w   ($3b6a,A5)
01E5BA: 3B6A00063B4E             move.w  ($6,A2), ($3b4e,A5)
01E5C0: 3B6A00083B50             move.w  ($8,A2), ($3b50,A5)
01E5C6: 302A000A                 move.w  ($a,A2), D0
01E5CA: 06400100                 addi.w  #$100, D0
01E5CE: 3B403B52                 move.w  D0, ($3b52,A5)
01E5D2: 08120000                 btst    #$0, (A2)
01E5D6: 6704                     beq     $1e5dc
01E5D8: 7000                     moveq   #$0, D0
01E5DA: 6004                     bra     $1e5e0
01E5DC: 303C0080                 move.w  #$80, D0
01E5E0: 4EBA1496                 jsr     ($1496,PC) ; ($1fa78)
01E5E4: 4EBA4448                 jsr     ($4448,PC) ; ($22a2e)
01E5E8: 4EBA42F8                 jsr     ($42f8,PC) ; ($228e2)
01E5EC: 257C0001E5AC00DE         move.l  #$1e5ac, ($de,A2)
01E5F4: 4E75                     rts
01E5F6: 257C0001E60A00DE         move.l  #$1e60a, ($de,A2)
01E5FE: 4E75                     rts

; ROM DATA 0x021894..0x02189c exclusive: Bereikte target, LOD0: directionele rust-sequence
; SHA256 6027e3e80c62d067fb22ba61a7a255c1a08532eee62f4f5fe629c8374dddb196
021894: 000A1E51FFFFFFFF                 dc.w $000A, $1E51, $FFFF, $FFFF

; ROM DATA 0x02189c..0x0218a4 exclusive: Bereikte target, LOD1
; SHA256 98b79b376409e18a78863c252d9f364c80283fef486267dc186bd1ad1be2b725
02189C: 000A1F29FFFFFFFF                 dc.w $000A, $1F29, $FFFF, $FFFF

; ROM DATA 0x0218a4..0x0218ac exclusive: Bereikte target, andere LOD
; SHA256 5ee6879e134ee593055f3aaaa1dd72e0afe16fae456fb16d12e4733b296328c9
0218A4: 000A21E8FFFFFFFF                 dc.w $000A, $21E8, $FFFF, $FFFF

; ROM DATA 0x0218ac..0x0218bc exclusive: Standingbody bij bezit/matchconflict, LOD0
; SHA256 5487f0aba1092af6da6fec1e57b0c127d2a8b8c56c0e4df73954f6199b1cbc5b
0218AC: 000F1D17000F1D1F000F1D27FFFFFFFF dc.w $000F, $1D17, $000F, $1D1F, $000F, $1D27, $FFFF, $FFFF

; ROM DATA 0x0218bc..0x0218cc exclusive: Standingbody bij bezit/matchconflict, LOD1
; SHA256 7d402bd939f1defc71de99a8fec10d17cc708c9ee366e4fa630a8c46ff871fec
0218BC: 000F1E91000F1E99000F1EA1FFFFFFFF dc.w $000F, $1E91, $000F, $1E99, $000F, $1EA1, $FFFF, $FFFF

; ROM DATA 0x0218cc..0x0218dc exclusive: Standingbody bij bezit/matchconflict, andere LOD
; SHA256 23d9e2db02d5bd92decf10ff33fcbe508f33580389dd17f2c615c958ccca7071
0218CC: 000A2054000A205C000A2064FFFFFFFF dc.w $000A, $2054, $000A, $205C, $000A, $2064, $FFFF, $FFFF

; ROM DATA 0x021930..0x02195c exclusive: Naderen, LOD0:10 frame/duration-paren en sentinel
; SHA256 435185945fde9241340e0449cf28985568384fe88affb62d5d6e5750374af209
021930: 00011DAD00011DB500011DBD00011DC5 dc.w $0001, $1DAD, $0001, $1DB5, $0001, $1DBD, $0001, $1DC5
021940: 00011DCD00011DD500011DDD00011DE5 dc.w $0001, $1DCD, $0001, $1DD5, $0001, $1DDD, $0001, $1DE5
021950: 00011DED00011DF5FFFFFFFF         dc.w $0001, $1DED, $0001, $1DF5, $FFFF, $FFFF

; ROM DATA 0x02195c..0x021988 exclusive: Naderen, LOD1
; SHA256 c7a497f42b881a51c22beeff7800463d8fec834d33503f1d9604e77133595676
02195C: 00011EA900011EB100011EB900011EC1 dc.w $0001, $1EA9, $0001, $1EB1, $0001, $1EB9, $0001, $1EC1
02196C: 00011EC900011ED100011ED900011EE1 dc.w $0001, $1EC9, $0001, $1ED1, $0001, $1ED9, $0001, $1EE1
02197C: 00011EE900011EF1FFFFFFFF         dc.w $0001, $1EE9, $0001, $1EF1, $FFFF, $FFFF

; ROM DATA 0x021988..0x0219b4 exclusive: Naderen, andere LOD
; SHA256 940004fb6f81b8c1ddd13954198ba17160a54e86f603a5810834c587a3d6d92e
021988: 000121240001212C000121340001213C dc.w $0001, $2124, $0001, $212C, $0001, $2134, $0001, $213C
021998: 000121440001214C000121540001215C dc.w $0001, $2144, $0001, $214C, $0001, $2154, $0001, $215C
0219A8: 000121640001216CFFFFFFFF         dc.w $0001, $2164, $0001, $216C, $FFFF, $FFFF

; ROM DATA 0x021f24..0x021f2c exclusive: Opvangbody, LOD0: één pair en sentinel
; SHA256 d1ea5711dce8fa302260908c4f2f2a6605635e4ce171a0c0fb68261ebd95ff76
021F24: 00281FA7FFFFFFFF                 dc.w $0028, $1FA7, $FFFF, $FFFF

; ROM DATA 0x021f2c..0x021f34 exclusive: Opvangbody, andere LOD
; SHA256 d1ea5711dce8fa302260908c4f2f2a6605635e4ce171a0c0fb68261ebd95ff76
021F2C: 00281FA7FFFFFFFF                 dc.w $0028, $1FA7, $FFFF, $FFFF

; ROM DATA 0x0226f0..0x0226f2 exclusive: Directionele handbalbasis2321, gebruikt door22a2e
; SHA256 3612ddaf46e149a4f583faf0face846585148f59e0ce2645594df83b5dc807e8
0226F0: 2321                             dc.w $2321

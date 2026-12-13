; Scorer10296 and10118: exact programmes, callbacks, live registers and shared tails
; C: logic/recovered_goal_actor.c :: powergoal_goal_actor_tick
; Contract: coroutine; source SHA256: 5bb8f7ee5664b5c7185e0c49f53ea9ba330cbc5a8b5d93e4680e4839bdf529f2
; Program SHA256: 3e8f8cfb966374c0941b50931986ef3ab346eab99a86c07e055c1386a4e9ed2d
; Entries: 0x00fd40, 0x010118, 0x0101f4, 0x0101fc, 0x01023a, 0x010246, 0x010296
; M17 extends the existing goal actor ABI. 10296 executes10c06,285 body intervals from three95-interval passes,40 sharedf5d8 updates,thenf5f0 and actual formation arrival.10118 offsets its target with2062,calls10b7a,uses byte5d to selectff0e or LONG100b4,executes seven callbacks in162 body intervals,thenbranches directlyf5f0. Every interval preserves actual signed counter/byte operations and liveA3/A4/D5/D6/D7. Render10118 carries actualD4 body height even when actor+0a retains a previous nonzero value at phase0;shadow3220 remains separate. Only callbacks101f4,101fc,1023a,fd40,10246 are claimed; adjacent10202/1021a are not in this programme. The four M16 selected context pairs remain unchanged; their saved sequence=f470/f474 is converted to actualA3=10118/10296 only at oracle import. IncomingD6 remains unknown and is tested with four arbitrary assignments. All action bytes execute unchanged in the68020 oracle; named projection/renderer/sound/scheduler queues are boundary stubs.
; Validation: build/pwrgoal/scorer-variants/validation.json [historical attestation only; original execution not repeated]
;

; Code interval begins at 0x00f5c4
00F5C4: 47F30200                 lea     (A3,D0.w*2), A3
00F5C8: D6D3                     adda.w  (A3), A3
00F5CA: 4ED3                     jmp     (A3)

; Code interval begins at 0x00fd40
00FD40: 4887                     ext.w   D7
00FD42: 3F3C0089                 move.w  #$89, -(A7)
00FD46: 4EB81886                 jsr     $1886.w
00FD4A: 548F                     addq.l  #2, A7
00FD4C: 4E75                     rts

; Code interval begins at 0x010118
010118: 3B7C00B80786             move.w  #$b8, ($786,A5)
01011E: 3007                     move.w  D7, D0
010120: 2207                     move.l  D7, D1
010122: 4841                     swap    D1
010124: 906A0006                 sub.w   ($6,A2), D0
010128: 926A0008                 sub.w   ($8,A2), D1
01012C: 4EB84DCE                 jsr     $4dce.w
010130: 06000080                 addi.b  #-$80, D0
010134: 323C0200                 move.w  #$200, D1
010138: 4EB82062                 jsr     $2062.w
01013C: DE40                     add.w   D0, D7
01013E: 4847                     swap    D7
010140: DE41                     add.w   D1, D7
010142: 4847                     swap    D7
010144: 4EBA0A34                 jsr     ($a34,PC) ; ($10b7a)
010148: 7010                     moveq   #$10, D0
01014A: D02A005D                 add.b   ($5d,A2), D0
01014E: EA08                     lsr.b   #5, D0
010150: 5500                     subq.b  #2, D0
010152: 6700FDBA                 beq     $ff0e
010156: 6A06                     bpl     $1015e
010158: 0885001F                 bclr    #$1f, D5
01015C: 6004                     bra     $10162
01015E: 08C5001F                 bset    #$1f, D5
010162: 357C00100088             move.w  #$10, ($88,A2)
010168: 4A85                     tst.l   D5
01016A: 6A02                     bpl     $1016e
01016C: 5345                     subq.w  #1, D5
01016E: 47FAFF44                 lea     (-$bc,PC) ; ($100b4), A3
010172: 7C00                     moveq   #$0, D6
010174: 426D077A                 clr.w   ($77a,A5)
010178: 6004                     bra     $1017e
01017A: 5347                     subq.w  #1, D7
01017C: 6E14                     bgt     $10192
01017E: 2E1B                     move.l  (A3)+, D7
010180: 676E                     beq     $101f0
010182: 6A0A                     bpl     $1018e
010184: 0887001F                 bclr    #$1f, D7
010188: 4EB07990                 jsr     (D7.l)
01018C: 60F0                     bra     $1017e
01018E: 3A07                     move.w  D7, D5
010190: 4847                     swap    D7
010192: DD2D077B                 add.b   D6, ($77b,A5)
010196: 7000                     moveq   #$0, D0
010198: 7800                     moveq   #$0, D4
01019A: 102D077B                 move.b  ($77b,A5), D0
01019E: 670E                     beq     $101ae
0101A0: 4EB8200A                 jsr     $200a.w
0101A4: EE48                     lsr.w   #7, D0
0101A6: 3200                     move.w  D0, D1
0101A8: 3540000A                 move.w  D0, ($a,A2)
0101AC: 3800                     move.w  D0, D4
0101AE: 4EBA0ACA                 jsr     ($aca,PC) ; ($10c7a)
0101B2: 4EB845FA                 jsr     $45fa.w
0101B6: 4EB84730                 jsr     $4730.w
0101BA: 2005                     move.l  D5, D0
0101BC: 302DFC48                 move.w  (-$3b8,A5), D0
0101C0: 303B0320FEEC             move.w  (-$114,PC,D0.w*2), D0
0101C6: D045                     add.w   D5, D0
0101C8: 4EB831A0                 jsr     $31a0.w
0101CC: 4CAA000C0006             movem.w ($6,A2), D2-D3
0101D2: 4EB84580                 jsr     $4580.w
0101D6: 4EB84730                 jsr     $4730.w
0101DA: 7000                     moveq   #$0, D0
0101DC: 303C03D5                 move.w  #$3d5, D0
0101E0: 4EB83220                 jsr     $3220.w
0101E4: 3F3C0001                 move.w  #$1, -(A7)
0101E8: 4EB80974                 jsr     $974.w
0101EC: 544F                     addq.w  #2, A7
0101EE: 608A                     bra     $1017a
0101F0: 6000F3FE                 bra     $f5f0
0101F4: 357C00100088             move.w  #$10, ($88,A2)
0101FA: 4E75                     rts
0101FC: 426A0088                 clr.w   ($88,A2)
010200: 4E75                     rts

; Code interval begins at 0x01023a
01023A: 426A000A                 clr.w   ($a,A2)
01023E: 426D077A                 clr.w   ($77a,A5)
010242: 7C04                     moveq   #$4, D6
010244: 4E75                     rts
010246: 3F3C0074                 move.w  #$74, -(A7)
01024A: 4EB81886                 jsr     $1886.w
01024E: 548F                     addq.l  #2, A7
010250: 426A000A                 clr.w   ($a,A2)
010254: 426D077A                 clr.w   ($77a,A5)
010258: 7C00                     moveq   #$0, D6
01025A: 4E75                     rts

; Code interval begins at 0x010296
010296: 3B7C00B80786             move.w  #$b8, ($786,A5)
01029C: 4EBA0968                 jsr     ($968,PC) ; ($10c06)
0102A0: 357C00180088             move.w  #$18, ($88,A2)
0102A6: 426D077A                 clr.w   ($77a,A5)
0102AA: 3B7C00030778             move.w  #$3, ($778,A5)
0102B0: 47FAFFB0                 lea     (-$50,PC) ; ($10262), A3
0102B4: 3A2A005C                 move.w  ($5c,A2), D5
0102B8: 3E1B                     move.w  (A3)+, D7
0102BA: 5347                     subq.w  #1, D7
0102BC: 6E10                     bgt     $102ce
0102BE: 544B                     addq.w  #2, A3
0102C0: 3E1B                     move.w  (A3)+, D7
0102C2: 6A0A                     bpl     $102ce
0102C4: 536D0778                 subq.w  #1, ($778,A5)
0102C8: 6F54                     ble     $1031e
0102CA: D6C7                     adda.w  D7, A3
0102CC: 60EA                     bra     $102b8
0102CE: 7000                     moveq   #$0, D0
0102D0: 102D077A                 move.b  ($77a,A5), D0
0102D4: 066D02AA077A             addi.w  #$2aa, ($77a,A5)
0102DA: 4EB8200A                 jsr     $200a.w
0102DE: 48C0                     ext.l   D0
0102E0: ED80                     asl.l   #6, D0
0102E2: 4840                     swap    D0
0102E4: 3205                     move.w  D5, D1
0102E6: 4A85                     tst.l   D5
0102E8: 6A04                     bpl     $102ee
0102EA: D200                     add.b   D0, D1
0102EC: 6002                     bra     $102f0
0102EE: 9200                     sub.b   D0, D1
0102F0: 3541005C                 move.w  D1, ($5c,A2)
0102F4: 4EBA0984                 jsr     ($984,PC) ; ($10c7a)
0102F8: 4EBA0A58                 jsr     ($a58,PC) ; ($10d52)
0102FC: 4EBAD7D6                 jsr     (-$282a,PC) ; ($dad4)
010300: 2005                     move.l  D5, D0
010302: 302DFC48                 move.w  (-$3b8,A5), D0
010306: 303B0320FF54             move.w  (-$ac,PC,D0.w*2), D0
01030C: D053                     add.w   (A3), D0
01030E: 4EB831A0                 jsr     $31a0.w
010312: 3F3C0001                 move.w  #$1, -(A7)
010316: 4EB80974                 jsr     $974.w
01031A: 544F                     addq.w  #2, A7
01031C: 609C                     bra     $102ba
01031E: 3545005C                 move.w  D5, ($5c,A2)
010322: 357C00200088             move.w  #$20, ($88,A2)
010328: 6000F2AE                 bra     $f5d8

; ROM DATA 0x0100ae..0x0100b4 exclusive: 10118 LOD body bases:1002/1002/1002
; SHA256 f42d3dc0f80f9b666d242801815cd5e847901ca035e6e3905bc1c4e08666f1ca
0100AE: 100210021002                     dc.w $1002, $1002, $1002

; ROM DATA 0x0100b4..0x010118 exclusive: 10118 LONG programme:17 positive duration/pose entries,7 tagged callback calls,zero terminator
; SHA256 590b09d879a00e8b2c1bff3926cbf133164bce0a02e99f1bd68d5b19659dc81d
0100B4: 0008000000080001800101F400080002 dc.l $00080000, $00080001, $800101F4, $00080002
0100C4: 000800030008000400080005800101FC dc.l $00080003, $00080004, $00080005, $800101FC
0100D4: 00080000800101F40008000100080002 dc.l $00080000, $800101F4, $00080001, $00080002
0100E4: 000800030008000400040001800101FC dc.l $00080003, $00080004, $00040001, $800101FC
0100F4: 000800058001023A0008000600080007 dc.l $00080005, $8001023A, $00080006, $00080007
010104: 8000FD400010000880010246001E0009 dc.l $8000FD40, $00100008, $80010246, $001E0009
010114: 00000000                         dc.l $00000000

; ROM DATA 0x01025c..0x010262 exclusive: 10296 LOD overlay bases:1277/1277/1277
; SHA256 84615c000663936a092a489612c786f8fb3ab6234f59002d33bb0a43258ab93b
01025C: 127712771277                     dc.w $1277, $1277, $1277

; ROM DATA 0x010262..0x01028c exclusive: 10296 ten duration/pose pairs and signed rewind-42
; SHA256 47f10a49a9faf88043c812df84d099050dfb58724e7200f0fa74ef302abb6b1a
010262: 00080005001600060006000700060008 dc.w $0008, $0005, $0016, $0006, $0006, $0007, $0006, $0008
010272: 00060009000800000016000100060002 dc.w $0006, $0009, $0008, $0000, $0016, $0001, $0006, $0002
010282: 0006000300060004FFD6             dc.w $0006, $0003, $0006, $0004, $FFD6

; ROM DATA 0x00208a..0x00228a exclusive: Q15 cosine words;200a uses low-byte phase+c0
; SHA256 ac630ad052034c1dec1385f6f7aefd1aef91de1c7924cd7dbb0cc971de82b1b9
00208A: 7FFF7FF57FD77FA67F617F087E9C7E1C dc.w $7FFF, $7FF5, $7FD7, $7FA6, $7F61, $7F08, $7E9C, $7E1C
00209A: 7D897CE27C297B5C7A7C79897883776B dc.w $7D89, $7CE2, $7C29, $7B5C, $7A7C, $7989, $7883, $776B
0020AA: 7640750373B5725470E16F5E6DC96C23 dc.w $7640, $7503, $73B5, $7254, $70E1, $6F5E, $6DC9, $6C23
0020BA: 6A6C68A566CE64E762F160EB5ED65CB3 dc.w $6A6C, $68A5, $66CE, $64E7, $62F1, $60EB, $5ED6, $5CB3
0020CA: 5A81584255F4539A51334EBF4C3F49B3 dc.w $5A81, $5842, $55F4, $539A, $5133, $4EBF, $4C3F, $49B3
0020DA: 471C447A41CD3F163C56398C36B933DE dc.w $471C, $447A, $41CD, $3F16, $3C56, $398C, $36B9, $33DE
0020EA: 30FB2E102B1E2826252722231F191C0B dc.w $30FB, $2E10, $2B1E, $2826, $2527, $2223, $1F19, $1C0B
0020FA: 18F815E112C70FAB0C8B096A06470324 dc.w $18F8, $15E1, $12C7, $0FAB, $0C8B, $096A, $0647, $0324
00210A: 0000FCDCF9B9F696F375F055ED39EA1F dc.w $0000, $FCDC, $F9B9, $F696, $F375, $F055, $ED39, $EA1F
00211A: E708E3F5E0E7DDDDDAD9D7DAD4E2D1F0 dc.w $E708, $E3F5, $E0E7, $DDDD, $DAD9, $D7DA, $D4E2, $D1F0
00212A: CF05CC22C947C674C3AAC0EABE33BB86 dc.w $CF05, $CC22, $C947, $C674, $C3AA, $C0EA, $BE33, $BB86
00213A: B8E4B64DB3C1B141AECDAC66AA0CA7BE dc.w $B8E4, $B64D, $B3C1, $B141, $AECD, $AC66, $AA0C, $A7BE
00214A: A57FA34DA12A9F159D0F9B199932975B dc.w $A57F, $A34D, $A12A, $9F15, $9D0F, $9B19, $9932, $975B
00215A: 959493DD923790A28F1F8DAC8C4B8AFD dc.w $9594, $93DD, $9237, $90A2, $8F1F, $8DAC, $8C4B, $8AFD
00216A: 89C08895877D8677858484A483D7831E dc.w $89C0, $8895, $877D, $8677, $8584, $84A4, $83D7, $831E
00217A: 827781E4816480F8809F805A8029800B dc.w $8277, $81E4, $8164, $80F8, $809F, $805A, $8029, $800B
00218A: 8001800B8029805A809F80F8816481E4 dc.w $8001, $800B, $8029, $805A, $809F, $80F8, $8164, $81E4
00219A: 8277831E83D784A485848677877D8895 dc.w $8277, $831E, $83D7, $84A4, $8584, $8677, $877D, $8895
0021AA: 89C08AFD8C4B8DAC8F1F90A2923793DD dc.w $89C0, $8AFD, $8C4B, $8DAC, $8F1F, $90A2, $9237, $93DD
0021BA: 9594975B99329B199D0F9F15A12AA34D dc.w $9594, $975B, $9932, $9B19, $9D0F, $9F15, $A12A, $A34D
0021CA: A57FA7BEAA0CAC66AECDB141B3C1B64D dc.w $A57F, $A7BE, $AA0C, $AC66, $AECD, $B141, $B3C1, $B64D
0021DA: B8E4BB86BE33C0EAC3AAC674C947CC22 dc.w $B8E4, $BB86, $BE33, $C0EA, $C3AA, $C674, $C947, $CC22
0021EA: CF05D1F0D4E2D7DADAD9DDDDE0E7E3F5 dc.w $CF05, $D1F0, $D4E2, $D7DA, $DAD9, $DDDD, $E0E7, $E3F5
0021FA: E708EA1FED39F055F375F696F9B9FCDC dc.w $E708, $EA1F, $ED39, $F055, $F375, $F696, $F9B9, $FCDC
00220A: 000003240647096A0C8B0FAB12C715E1 dc.w $0000, $0324, $0647, $096A, $0C8B, $0FAB, $12C7, $15E1
00221A: 18F81C0B1F192223252728262B1E2E10 dc.w $18F8, $1C0B, $1F19, $2223, $2527, $2826, $2B1E, $2E10
00222A: 30FB33DE36B9398C3C563F1641CD447A dc.w $30FB, $33DE, $36B9, $398C, $3C56, $3F16, $41CD, $447A
00223A: 471C49B34C3F4EBF5133539A55F45842 dc.w $471C, $49B3, $4C3F, $4EBF, $5133, $539A, $55F4, $5842
00224A: 5A815CB35ED660EB62F164E766CE68A5 dc.w $5A81, $5CB3, $5ED6, $60EB, $62F1, $64E7, $66CE, $68A5
00225A: 6A6C6C236DC96F5E70E1725473B57503 dc.w $6A6C, $6C23, $6DC9, $6F5E, $70E1, $7254, $73B5, $7503
00226A: 7640776B788379897A7C7B5C7C297CE2 dc.w $7640, $776B, $7883, $7989, $7A7C, $7B5C, $7C29, $7CE2
00227A: 7D897E1C7E9C7F087F617FA67FD77FF5 dc.w $7D89, $7E1C, $7E9C, $7F08, $7F61, $7FA6, $7FD7, $7FF5

; ROM DATA 0x00228a..0x00248a exclusive: Q14 cosine words used by2062 and10c7a
; SHA256 9daea6b5a39be854642473ddebb5f32f795d9ae9b8b9e254ee042734d1085a1a
00228A: 40003FFB3FEC3FD33FB13F843F4E3F0E dc.w $4000, $3FFB, $3FEC, $3FD3, $3FB1, $3F84, $3F4E, $3F0E
00229A: 3EC53E713E143DAE3D3E3CC53C423BB6 dc.w $3EC5, $3E71, $3E14, $3DAE, $3D3E, $3CC5, $3C42, $3BB6
0022AA: 3B203A8239DA392A387137AF36E53612 dc.w $3B20, $3A82, $39DA, $392A, $3871, $37AF, $36E5, $3612
0022BA: 3536345333673274317930762F6B2E5A dc.w $3536, $3453, $3367, $3274, $3179, $3076, $2F6B, $2E5A
0022CA: 2D412C212AFA29CD2899275F261F24DA dc.w $2D41, $2C21, $2AFA, $29CD, $2899, $275F, $261F, $24DA
0022DA: 238E223D20E71F8B1E2B1CC61B5D19EF dc.w $238E, $223D, $20E7, $1F8B, $1E2B, $1CC6, $1B5D, $19EF
0022EA: 187D1708158F1413129411110F8C0E05 dc.w $187D, $1708, $158F, $1413, $1294, $1111, $0F8C, $0E05
0022FA: 0C7C0AF1096407D5064504B503230192 dc.w $0C7C, $0AF1, $0964, $07D5, $0645, $04B5, $0323, $0192
00230A: 0000FE6EFCDDFB4BF9BBF82BF69CF50F dc.w $0000, $FE6E, $FCDD, $FB4B, $F9BB, $F82B, $F69C, $F50F
00231A: F384F1FBF074EEEFED6CEBEDEA71E8F8 dc.w $F384, $F1FB, $F074, $EEEF, $ED6C, $EBED, $EA71, $E8F8
00232A: E783E611E4A3E33AE1D5E075DF19DDC3 dc.w $E783, $E611, $E4A3, $E33A, $E1D5, $E075, $DF19, $DDC3
00233A: DC72DB26D9E1D8A1D767D633D506D3DF dc.w $DC72, $DB26, $D9E1, $D8A1, $D767, $D633, $D506, $D3DF
00234A: D2BFD1A6D095CF8ACE87CD8CCC99CBAD dc.w $D2BF, $D1A6, $D095, $CF8A, $CE87, $CD8C, $CC99, $CBAD
00235A: CACAC9EEC91BC851C78FC6D6C626C57E dc.w $CACA, $C9EE, $C91B, $C851, $C78F, $C6D6, $C626, $C57E
00236A: C4E0C44AC3BEC33BC2C2C252C1ECC18F dc.w $C4E0, $C44A, $C3BE, $C33B, $C2C2, $C252, $C1EC, $C18F
00237A: C13BC0F2C0B2C07CC04FC02DC014C005 dc.w $C13B, $C0F2, $C0B2, $C07C, $C04F, $C02D, $C014, $C005
00238A: C000C005C014C02DC04FC07CC0B2C0F2 dc.w $C000, $C005, $C014, $C02D, $C04F, $C07C, $C0B2, $C0F2
00239A: C13BC18FC1ECC252C2C2C33BC3BEC44A dc.w $C13B, $C18F, $C1EC, $C252, $C2C2, $C33B, $C3BE, $C44A
0023AA: C4E0C57EC626C6D6C78FC851C91BC9EE dc.w $C4E0, $C57E, $C626, $C6D6, $C78F, $C851, $C91B, $C9EE
0023BA: CACACBADCC99CD8CCE87CF8AD095D1A6 dc.w $CACA, $CBAD, $CC99, $CD8C, $CE87, $CF8A, $D095, $D1A6
0023CA: D2BFD3DFD506D633D767D8A1D9E1DB26 dc.w $D2BF, $D3DF, $D506, $D633, $D767, $D8A1, $D9E1, $DB26
0023DA: DC72DDC3DF19E075E1D5E33AE4A3E611 dc.w $DC72, $DDC3, $DF19, $E075, $E1D5, $E33A, $E4A3, $E611
0023EA: E783E8F8EA71EBEDED6CEEEFF074F1FB dc.w $E783, $E8F8, $EA71, $EBED, $ED6C, $EEEF, $F074, $F1FB
0023FA: F384F50FF69CF82BF9BBFB4BFCDDFE6E dc.w $F384, $F50F, $F69C, $F82B, $F9BB, $FB4B, $FCDD, $FE6E
00240A: 00000192032304B5064507D509640AF1 dc.w $0000, $0192, $0323, $04B5, $0645, $07D5, $0964, $0AF1
00241A: 0C7C0E050F8C111112941413158F1708 dc.w $0C7C, $0E05, $0F8C, $1111, $1294, $1413, $158F, $1708
00242A: 187D19EF1B5D1CC61E2B1F8B20E7223D dc.w $187D, $19EF, $1B5D, $1CC6, $1E2B, $1F8B, $20E7, $223D
00243A: 238E24DA261F275F289929CD2AFA2C21 dc.w $238E, $24DA, $261F, $275F, $2899, $29CD, $2AFA, $2C21
00244A: 2D412E5A2F6B30763179327433673453 dc.w $2D41, $2E5A, $2F6B, $3076, $3179, $3274, $3367, $3453
00245A: 3536361236E537AF3871392A39DA3A82 dc.w $3536, $3612, $36E5, $37AF, $3871, $392A, $39DA, $3A82
00246A: 3B203BB63C423CC53D3E3DAE3E143E71 dc.w $3B20, $3BB6, $3C42, $3CC5, $3D3E, $3DAE, $3E14, $3E71
00247A: 3EC53F0E3F4E3F843FB13FD33FEC3FFB dc.w $3EC5, $3F0E, $3F4E, $3F84, $3FB1, $3FD3, $3FEC, $3FFB

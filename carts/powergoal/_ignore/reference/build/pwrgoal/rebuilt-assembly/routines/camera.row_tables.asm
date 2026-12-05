; Rijschalen en drie oorspronkelijke F3-videostromen
; C: logic/recovered_camera.c :: row_tables
; Contract: internal-helper; source SHA256: 6e240d48d6e8876d0d73c282c1d92269d578e1fe1bd00950700f60ebff817137
; Program SHA256: 3e8f8cfb966374c0941b50931986ef3ab346eab99a86c07e055c1386a4e9ed2d
; Entries: 0x0047d0
; Writes WorkRAMf820.. and F3streams624400/628400/62a400 plus810cbank; original post-horizon tail, partial-row updates and overlapping32bit range-cache copies retained. NULLvideo discards only video writes.
; Validation: build/pwrgoal/camera/validation.json [historical attestation only; original execution not repeated]
;

; Code interval begins at 0x0047d0
0047D0: 3A2DFC32                 move.w  (-$3ce,A5), D5
0047D4: 49F053B000624400         lea     ($624400,D5.w*2), A4
0047DC: D8ED810C                 adda.w  (-$7ef4,A5), A4
0047E0: 362DFC38                 move.w  (-$3c8,A5), D3
0047E4: 5343                     subq.w  #1, D3
0047E6: 4EBA010C                 jsr     ($10c,PC) ; ($48f4)
0047EA: 382DFC2C                 move.w  (-$3d4,A5), D4
0047EE: 3E2DFC24                 move.w  (-$3dc,A5), D7
0047F2: 3B45FC3E                 move.w  D5, (-$3c2,A5)
0047F6: 3F00                     move.w  D0, -(A7)
0047F8: 3004                     move.w  D4, D0
0047FA: 48C0                     ext.l   D0
0047FC: EF88                     lsl.l   #7, D0
0047FE: 3407                     move.w  D7, D2
004800: 48C2                     ext.l   D2
004802: D482                     add.l   D2, D2
004804: D082                     add.l   D2, D0
004806: 2406                     move.l  D6, D2
004808: 4C402002                 divu.l  D0, D2; (2+)
00480C: 3207                     move.w  D7, D1
00480E: EC41                     asr.w   #6, D1
004810: D244                     add.w   D4, D1
004812: 48C1                     ext.l   D1
004814: 202DFC2E                 move.l  (-$3d2,A5), D0
004818: 4C410000                 divu.l  D1, D0; (2+)
00481C: 48C4                     ext.l   D4
00481E: 222DFC2E                 move.l  (-$3d2,A5), D1
004822: 4C441001                 divu.l  D4, D1; (2+)
004826: 9081                     sub.l   D1, D0
004828: 4C420800                 divs.l  D2, D0; (2+)
00482C: 3B40FC28                 move.w  D0, (-$3d8,A5)
004830: 382DFC32                 move.w  (-$3ce,A5), D4
004834: 4DF54520F820             lea     (-$7e0,A5,D4.w*4), A6
00483A: 45F043B000628400         lea     ($628400,D4.w*2), A2
004842: D4ED810C                 adda.w  (-$7ef4,A5), A2
004846: 47EA2000                 lea     ($2000,A2), A3
00484A: 3C05                     move.w  D5, D6
00484C: 9A44                     sub.w   D4, D5
00484E: 655A                     bcs     $48aa
004850: BA6DFC38                 cmp.w   (-$3c8,A5), D5
004854: 6D06                     blt     $485c
004856: 3A2DFC38                 move.w  (-$3c8,A5), D5
00485A: 5345                     subq.w  #1, D5
00485C: 48C4                     ext.l   D4
00485E: 4C004004                 mulu.l  D0, D4; (2+)
004862: D284                     add.l   D4, D1
004864: 91C8                     suba.l  A0, A0
004866: 263C80000000             move.l  #$80000000, D3
00486C: 2CC1                     move.l  D1, (A6)+
00486E: 2803                     move.l  D3, D4
004870: 4C414004                 divu.l  D1, D4; (2+)
004874: D844                     add.w   D4, D4
004876: 4444                     neg.w   D4
004878: 183C0080                 move.b  #$80, D4
00487C: 34C4                     move.w  D4, (A2)+
00487E: B848                     cmp.w   A0, D4
004880: 6720                     beq     $48a2
004882: 3044                     movea.w D4, A0
004884: E04C                     lsr.w   #8, D4
004886: 343C0200                 move.w  #$200, D2
00488A: 9444                     sub.w   D4, D2
00488C: C5FCFF60                 muls.w  #$ff60, D2
004890: E482                     asr.l   #2, D2
004892: D844                     add.w   D4, D4
004894: D844                     add.w   D4, D4
004896: D842                     add.w   D2, D4
004898: 3404                     move.w  D4, D2
00489A: 06425000                 addi.w  #$5000, D2
00489E: 0A42003F                 eori.w  #$3f, D2
0048A2: 36C2                     move.w  D2, (A3)+
0048A4: D280                     add.l   D0, D1
0048A6: 51CDFFC4                 dbra    D5, $486c
0048AA: 361F                     move.w  (A7)+, D3
0048AC: 4843                     swap    D3
0048AE: 70FF                     moveq   #-$1, D0
0048B0: 4C410000                 divu.l  D1, D0; (2+)
0048B4: 322DFC36                 move.w  (-$3ca,A5), D1
0048B8: D26DFC3C                 add.w   (-$3c4,A5), D1
0048BC: 5341                     subq.w  #1, D1
0048BE: 9246                     sub.w   D6, D1
0048C0: 6324                     bls     $48e6
0048C2: 7A01                     moveq   #$1, D5
0048C4: 3C2D810A                 move.w  (-$7ef6,A5), D6
0048C8: 34C8                     move.w  A0, (A2)+
0048CA: 36C2                     move.w  D2, (A3)+
0048CC: 2803                     move.l  D3, D4
0048CE: 4844                     swap    D4
0048D0: 9845                     sub.w   D5, D4
0048D2: BD44                     eor.w   D6, D4
0048D4: 024403FF                 andi.w  #$3ff, D4
0048D8: 00440200                 ori.w   #$200, D4
0048DC: 38C4                     move.w  D4, (A4)+
0048DE: D680                     add.l   D0, D3
0048E0: 5245                     addq.w  #1, D5
0048E2: 51C9FFE4                 dbra    D1, $48c8
0048E6: 2B6DFC32FC34             move.l  (-$3ce,A5), (-$3cc,A5)
0048EC: 2B6DFC38FC3A             move.l  (-$3c8,A5), (-$3c6,A5)
0048F2: 4E75                     rts

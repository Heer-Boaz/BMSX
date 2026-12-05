; Taak6: actuele coëfficiënten, rijtabellen en herbouwtellers
; C: logic/recovered_camera.c :: powergoal_camera_projection_tick
; Contract: coroutine; source SHA256: 6e240d48d6e8876d0d73c282c1d92269d578e1fe1bd00950700f60ebff817137
; Program SHA256: 3e8f8cfb966374c0941b50931986ef3ab346eab99a86c07e055c1386a4e9ed2d
; Entries: 0x00445e
; Resumes original445e with D2previousY,D3angle,D4focal,D5height and two-byte local refresh counter. Preserves original full versus scroll-only rebuild and fc40/fc42 lag. Cold4418 initialization is outside import/resume API.
; Validation: build/pwrgoal/camera/validation.json [historical attestation only; original execution not repeated]
;

; Code interval begins at 0x00445e
00445E: 544F                     addq.w  #2, A7
004460: 7000                     moveq   #$0, D0
004462: 322DFC2A                 move.w  (-$3d6,A5), D1
004466: 670A                     beq     $4472
004468: 5200                     addq.b  #1, D0
00446A: 0C410028                 cmpi.w  #$28, D1
00446E: 6D02                     blt     $4472
004470: 5200                     addq.b  #1, D0
004472: 3B40FC48                 move.w  D0, (-$3b8,A5)
004476: 3B6D813CFC44             move.w  (-$7ec4,A5), (-$3bc,A5)
00447C: B66DFC2A                 cmp.w   (-$3d6,A5), D3
004480: 6626                     bne     $44a8
004482: B86DFC2E                 cmp.w   (-$3d2,A5), D4
004486: 6620                     bne     $44a8
004488: BA6DFC2C                 cmp.w   (-$3d4,A5), D5
00448C: 661A                     bne     $44a8
00448E: 4A17                     tst.b   (A7)
004490: 6612                     bne     $44a4
004492: B46DFC44                 cmp.w   (-$3bc,A5), D2
004496: 663A                     bne     $44d2
004498: 4A2F0001                 tst.b   ($1,A7)
00449C: 67B8                     beq     $4456
00449E: 532F0001                 subq.b  #1, ($1,A7)
0044A2: 6034                     bra     $44d8
0044A4: 5317                     subq.b  #1, (A7)
0044A6: 6008                     bra     $44b0
0044A8: 3EBC0200                 move.w  #$200, (A7)
0044AC: 51ED033E                 sf      ($33e,A5)
0044B0: 4EBA02F0                 jsr     ($2f0,PC) ; ($47a2)
0044B4: 3B6DFC42FC40             move.w  (-$3be,A5), (-$3c0,A5)
0044BA: 342DFC44                 move.w  (-$3bc,A5), D2
0044BE: 3B42FC42                 move.w  D2, (-$3be,A5)
0044C2: 362DFC2A                 move.w  (-$3d6,A5), D3
0044C6: 382DFC2E                 move.w  (-$3d2,A5), D4
0044CA: 3A2DFC2C                 move.w  (-$3d4,A5), D5
0044CE: 6000FF86                 bra     $4456
0044D2: 1F7C00020001             move.b  #$2, ($1,A7)
0044D8: 302DFC2A                 move.w  (-$3d6,A5), D0
0044DC: 3400                     move.w  D0, D2
0044DE: 4EB857F0                 jsr     $57f0.w
0044E2: 3E00                     move.w  D0, D7
0044E4: 3B47FC24                 move.w  D7, (-$3dc,A5)
0044E8: 3002                     move.w  D2, D0
0044EA: 4EB857FC                 jsr     $57fc.w
0044EE: 3B40FC26                 move.w  D0, (-$3da,A5)
0044F2: C1EDFC2E                 muls.w  (-$3d2,A5), D0
0044F6: 2C00                     move.l  D0, D6
0044F8: DC86                     add.l   D6, D6
0044FA: 2B46FC20                 move.l  D6, (-$3e0,A5)
0044FE: 382DFC2C                 move.w  (-$3d4,A5), D4
004502: 322DFC46                 move.w  (-$3ba,A5), D1
004506: 926DFC40                 sub.w   (-$3c0,A5), D1
00450A: 48C1                     ext.l   D1
00450C: 3004                     move.w  D4, D0
00450E: 4840                     swap    D0
004510: 4240                     clr.w   D0
004512: 4C410000                 divu.l  D1, D0; (2+)
004516: 3207                     move.w  D7, D1
004518: 48C1                     ext.l   D1
00451A: D281                     add.l   D1, D1
00451C: D081                     add.l   D1, D0
00451E: 2206                     move.l  D6, D1
004520: 4C401001                 divu.l  D0, D1; (2+)
004524: 302DFC3E                 move.w  (-$3c2,A5), D0
004528: 0C4000DF                 cmpi.w  #$df, D0
00452C: 652A                     bcs     $4558
00452E: 0C4100DF                 cmpi.w  #$df, D1
004532: 6400FF80                 bcc     $44b4
004536: 3B41FC32                 move.w  D1, (-$3ce,A5)
00453A: 4441                     neg.w   D1
00453C: 064100E0                 addi.w  #$e0, D1
004540: 3B41FC38                 move.w  D1, (-$3c8,A5)
004544: 4EBA028A                 jsr     ($28a,PC) ; ($47d0)
004548: 3B7C0000FC32             move.w  #$0, (-$3ce,A5)
00454E: 3B7C00E0FC38             move.w  #$e0, (-$3c8,A5)
004554: 6000FF5E                 bra     $44b4
004558: 0C4100DF                 cmpi.w  #$df, D1
00455C: 6504                     bcs     $4562
00455E: 3200                     move.w  D0, D1
004560: 60D4                     bra     $4536
004562: B041                     cmp.w   D1, D0
004564: 64D0                     bcc     $4536
004566: 3200                     move.w  D0, D1
004568: 60CC                     bra     $4536

; ROM DATA 0x0055f0..0x0057f0 exclusive: 256 original quarter-angle words;57f0 indexes forward,57fc indexes backward from57ee.
; SHA256 5e58cfb3597d5b9eb0243b7987a949c4e106ad9869e6ceb0a422f449727ea11d
0055F0: 000000C90192025B032403ED04B6057F dc.w $0000, $00C9, $0192, $025B, $0324, $03ED, $04B6, $057F
005600: 0647071007D908A2096A0A330AFB0BC3 dc.w $0647, $0710, $07D9, $08A2, $096A, $0A33, $0AFB, $0BC3
005610: 0C8B0D530E1B0EE30FAB107211391201 dc.w $0C8B, $0D53, $0E1B, $0EE3, $0FAB, $1072, $1139, $1201
005620: 12C8138E1455151B15E216A8176D1833 dc.w $12C8, $138E, $1455, $151B, $15E2, $16A8, $176D, $1833
005630: 18F819BD1A821B471C0B1CCF1D931E56 dc.w $18F8, $19BD, $1A82, $1B47, $1C0B, $1CCF, $1D93, $1E56
005640: 1F191FDC209F2161222322E523A62467 dc.w $1F19, $1FDC, $209F, $2161, $2223, $22E5, $23A6, $2467
005650: 252825E826A82767282628E529A32A61 dc.w $2528, $25E8, $26A8, $2767, $2826, $28E5, $29A3, $2A61
005660: 2B1F2BDC2C982D552E112ECC2F873041 dc.w $2B1F, $2BDC, $2C98, $2D55, $2E11, $2ECC, $2F87, $3041
005670: 30FB31B5326E332633DE3496354D3604 dc.w $30FB, $31B5, $326E, $3326, $33DE, $3496, $354D, $3604
005680: 36BA376F382438D8398C3A403AF23BA5 dc.w $36BA, $376F, $3824, $38D8, $398C, $3A40, $3AF2, $3BA5
005690: 3C563D073DB83E683F173FC540734121 dc.w $3C56, $3D07, $3DB8, $3E68, $3F17, $3FC5, $4073, $4121
0056A0: 41CE427A432543D0447A452445CD4675 dc.w $41CE, $427A, $4325, $43D0, $447A, $4524, $45CD, $4675
0056B0: 471C47C34869490F49B44A584AFB4B9E dc.w $471C, $47C3, $4869, $490F, $49B4, $4A58, $4AFB, $4B9E
0056C0: 4C3F4CE14D814E214EBF4F5E4FFB5097 dc.w $4C3F, $4CE1, $4D81, $4E21, $4EBF, $4F5E, $4FFB, $5097
0056D0: 513351CE52695302539B543354CA5560 dc.w $5133, $51CE, $5269, $5302, $539B, $5433, $54CA, $5560
0056E0: 55F5568A571D57B0584258D4596459F3 dc.w $55F5, $568A, $571D, $57B0, $5842, $58D4, $5964, $59F3
0056F0: 5A825B105B9D5C295CB45D3E5DC75E50 dc.w $5A82, $5B10, $5B9D, $5C29, $5CB4, $5D3E, $5DC7, $5E50
005700: 5ED75F5E5FE3606860EC616F61F16271 dc.w $5ED7, $5F5E, $5FE3, $6068, $60EC, $616F, $61F1, $6271
005710: 62F2637163EF646C64E8656365DD6657 dc.w $62F2, $6371, $63EF, $646C, $64E8, $6563, $65DD, $6657
005720: 66CF674667BD683268A66919698C69FD dc.w $66CF, $6746, $67BD, $6832, $68A6, $6919, $698C, $69FD
005730: 6A6D6ADC6B4A6BB86C246C8F6CF96D62 dc.w $6A6D, $6ADC, $6B4A, $6BB8, $6C24, $6C8F, $6CF9, $6D62
005740: 6DCA6E306E966EFB6F5F6FC170237083 dc.w $6DCA, $6E30, $6E96, $6EFB, $6F5F, $6FC1, $7023, $7083
005750: 70E27141719E71FA725572AF7307735F dc.w $70E2, $7141, $719E, $71FA, $7255, $72AF, $7307, $735F
005760: 73B5740B745F74B27504755575A575F4 dc.w $73B5, $740B, $745F, $74B2, $7504, $7555, $75A5, $75F4
005770: 7641768E76D97723776C77B477FA7840 dc.w $7641, $768E, $76D9, $7723, $776C, $77B4, $77FA, $7840
005780: 788478C77909794A798A79C87A057A42 dc.w $7884, $78C7, $7909, $794A, $798A, $79C8, $7A05, $7A42
005790: 7A7D7AB67AEF7B267B5D7B927BC57BF8 dc.w $7A7D, $7AB6, $7AEF, $7B26, $7B5D, $7B92, $7BC5, $7BF8
0057A0: 7C297C5A7C897CB77CE37D0F7D397D62 dc.w $7C29, $7C5A, $7C89, $7CB7, $7CE3, $7D0F, $7D39, $7D62
0057B0: 7D8A7DB07DD67DFA7E1D7E3F7E5F7E7F dc.w $7D8A, $7DB0, $7DD6, $7DFA, $7E1D, $7E3F, $7E5F, $7E7F
0057C0: 7E9D7EBA7ED57EF07F097F217F387F4D dc.w $7E9D, $7EBA, $7ED5, $7EF0, $7F09, $7F21, $7F38, $7F4D
0057D0: 7F627F757F877F977FA77FB57FC27FCE dc.w $7F62, $7F75, $7F87, $7F97, $7FA7, $7FB5, $7FC2, $7FCE
0057E0: 7FD87FE17FE97FF07FF67FFA7FFD7FFF dc.w $7FD8, $7FE1, $7FE9, $7FF0, $7FF6, $7FFA, $7FFD, $7FFF

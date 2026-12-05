; Contact leap, victim callback, ball takeover and original RTS
; C: logic/recovered_contact_action.c :: powergoal_contact_action_tick
; Contract: coroutine; source SHA256: 6428ed3e5ce708c9c776d3fb7a7521feb27dcbb7ba106cffae2c8660a60f189c
; Program SHA256: 3e8f8cfb966374c0941b50931986ef3ab346eab99a86c07e055c1386a4e9ed2d
; Entries: 0x032bd8
; A2 actor and A5 work-state base. Victim reloads from actor+7a; incoming D-registers are overwritten before use. Callbackb8a, sound6a, conditional claim2b22a, body preserve original order. Live D6=20/D7=14 integrate wrapping signed words through32cd8. Four ground preparation draws, ten XYZ airborne/body+shadow draws, six ground recovery draws and a21st non-yield RTS32cd6. Landing movement and first recovery draw share one interval. No field-bound clamp is added to the direct2062 movement. Completion only clears ballbit3 when actor still owns the ball, then returns to the retained caller.
; Validation: build/pwrgoal/contact-action/validation.json [historical attestation only; original execution not repeated]
;

; Code interval begins at 0x032bd8
032BD8: 08D20005                 bset    #$5, (A2)
032BDC: 426A0088                 clr.w   ($88,A2)
032BE0: 356A005C005E             move.w  ($5c,A2), ($5e,A2)
032BE6: 426A000A                 clr.w   ($a,A2)
032BEA: 426A009A                 clr.w   ($9a,A2)
032BEE: 7C14                     moveq   #$14, D6
032BF0: 7E0E                     moveq   #$e, D7
032BF2: 206A007A                 movea.l ($7a,A2), A0
032BF6: 082800050001             btst    #$5, ($1,A0)
032BFC: 6654                     bne     $32c52
032BFE: 4A6D0090                 tst.w   ($90,A5)
032C02: 664E                     bne     $32c52
032C04: 316A005E005E             move.w  ($5e,A2), ($5e,A0)
032C0A: 316A005E005C             move.w  ($5e,A2), ($5c,A0)
032C10: 0050C000                 ori.w   #$c000, (A0)
032C14: 08E80006003D             bset    #$6, ($3d,A0)
032C1A: 214A0082                 move.l  A2, ($82,A0)
032C1E: 3F280022                 move.w  ($22,A0), -(A7)
032C22: 4EB80B8A                 jsr     $b8a.w
032C26: 544F                     addq.w  #2, A7
032C28: 3F3C006A                 move.w  #$6a, -(A7)
032C2C: 4EB81886                 jsr     $1886.w
032C30: 548F                     addq.l  #2, A7
032C32: 082800060001             btst    #$6, ($1,A0)
032C38: 6718                     beq     $32c52
032C3A: 4EB90002B22A             jsr     $2b22a.l
032C40: 3B6A005C3B68             move.w  ($5c,A2), ($3b68,A5)
032C46: 3B6A00063B4E             move.w  ($6,A2), ($3b4e,A5)
032C4C: 3B6A00083B50             move.w  ($8,A2), ($3b50,A5)
032C52: 357C00040058             move.w  #$4, ($58,A2)
032C58: 357C0003005A             move.w  #$3, ($5a,A2)
032C5E: 536A0058                 subq.w  #1, ($58,A2)
032C62: 6B10                     bmi     $32c74
032C64: 4EBA009C                 jsr     ($9c,PC) ; ($32d02)
032C68: 3F3C0001                 move.w  #$1, -(A7)
032C6C: 4EB80974                 jsr     $974.w
032C70: 544F                     addq.w  #2, A7
032C72: 60EA                     bra     $32c5e
032C74: 357C0000005A             move.w  #$0, ($5a,A2)
032C7A: 3B7C00060836             move.w  #$6, ($836,A5)
032C80: 4EBA0056                 jsr     ($56,PC) ; ($32cd8)
032C84: 4A6A000A                 tst.w   ($a,A2)
032C88: 6B10                     bmi     $32c9a
032C8A: 4EBA0076                 jsr     ($76,PC) ; ($32d02)
032C8E: 3F3C0001                 move.w  #$1, -(A7)
032C92: 4EB80974                 jsr     $974.w
032C96: 544F                     addq.w  #2, A7
032C98: 60E6                     bra     $32c80
032C9A: 426A0004                 clr.w   ($4,A2)
032C9E: 426A000A                 clr.w   ($a,A2)
032CA2: 08920005                 bclr    #$5, (A2)
032CA6: 357C00060058             move.w  #$6, ($58,A2)
032CAC: 357C0003005A             move.w  #$3, ($5a,A2)
032CB2: 536A0058                 subq.w  #1, ($58,A2)
032CB6: 6B10                     bmi     $32cc8
032CB8: 4EBA0048                 jsr     ($48,PC) ; ($32d02)
032CBC: 3F3C0001                 move.w  #$1, -(A7)
032CC0: 4EB80974                 jsr     $974.w
032CC4: 544F                     addq.w  #2, A7
032CC6: 60EA                     bra     $32cb2
032CC8: 082A00060001             btst    #$6, ($1,A2)
032CCE: 6706                     beq     $32cd6
032CD0: 08AD00033B48             bclr    #$3, ($3b48,A5)
032CD6: 4E75                     rts
032CD8: 35460004                 move.w  D6, ($4,A2)
032CDC: 302A005E                 move.w  ($5e,A2), D0
032CE0: 3206                     move.w  D6, D1
032CE2: 4EB82062                 jsr     $2062.w
032CE6: D16A0006                 add.w   D0, ($6,A2)
032CEA: D36A0008                 add.w   D1, ($8,A2)
032CEE: DF6A009A                 add.w   D7, ($9a,A2)
032CF2: 302A009A                 move.w  ($9a,A2), D0
032CF6: E240                     asr.w   #1, D0
032CF8: 3540000A                 move.w  D0, ($a,A2)
032CFC: 5546                     subq.w  #2, D6
032CFE: 5747                     subq.w  #3, D7
032D00: 4E75                     rts
032D02: 302A005A                 move.w  ($5a,A2), D0
032D06: 6612                     bne     $32d1a
032D08: 064013D1                 addi.w  #$13d1, D0
032D0C: 4EB900017960             jsr     $17960.l
032D12: 7A00                     moveq   #$0, D5
032D14: 4EF9000177FA             jmp     $177fa.l
032D1A: E748                     lsl.w   #3, D0
032D1C: 06400F7C                 addi.w  #$f7c, D0
032D20: 4EF90001796E             jmp     $1796e.l

; ROM DATA 0x00228a..0x00248a exclusive: Original Q14 cosine words for2062 movement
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

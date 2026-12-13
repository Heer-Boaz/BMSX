; Moving field-contact action, two release variants and original get-up RTS
; C: logic/recovered_field_action.c :: powergoal_field_action_tick
; Contract: coroutine; source SHA256: 0a7a171f044874e4594e2aa2da29dbc3fc3c0290e075ed36a32528f8f00aeb55
; Program SHA256: 3e8f8cfb966374c0941b50931986ef3ab346eab99a86c07e055c1386a4e9ed2d
; Entries: 0x03271a, 0x032722
; 3271a sets variantWORD+8a=ffff (shot);32722 clears it (pass). MOVEQ32 initializes fullD6, preserved across974 yields. Four start draws, at most twelve constant-speed movement/contact draws, three decelerating held-ball draws if actually possessed, four decelerating follow draws, eight prone draws, then46 get-up draws via32ee8. Possession can shorten/start skip phases. Actor height is not cleared on entry. Original A3/D5 are live across get-up; actual RTS32f2e returns to selector2fe4c/2fe32 in the same actor update, not14ba8. The caller owns outer selector/attack state changes.
; Validation: build/pwrgoal/field-action/validation.json [historical attestation only; original execution not repeated]
;

; Code interval begins at 0x03271a
03271A: 357CFFFF008A             move.w  #$ffff, ($8a,A2)
032720: 6004                     bra     $32726
032722: 426A008A                 clr.w   ($8a,A2)
032726: 3B7C00110836             move.w  #$11, ($836,A5)
03272C: 08D20005                 bset    #$5, (A2)
032730: 426A0088                 clr.w   ($88,A2)
032734: 426A0004                 clr.w   ($4,A2)
032738: 356A005C005E             move.w  ($5c,A2), ($5e,A2)
03273E: 7C20                     moveq   #$20, D6
032740: 357C00040058             move.w  #$4, ($58,A2)
032746: 357C0000005A             move.w  #$0, ($5a,A2)
03274C: 536A0058                 subq.w  #1, ($58,A2)
032750: 6B1A                     bmi     $3276c
032752: 4A2D3B48                 tst.b   ($3b48,A5)
032756: 6B46                     bmi     $3279e
032758: 4EBA01CA                 jsr     ($1ca,PC) ; ($32924)
03275C: 4EBA0156                 jsr     ($156,PC) ; ($328b4)
032760: 3F3C0001                 move.w  #$1, -(A7)
032764: 4EB80974                 jsr     $974.w
032768: 544F                     addq.w  #2, A7
03276A: 60E0                     bra     $3274c
03276C: 357C000C0058             move.w  #$c, ($58,A2)
032772: 357C0001005A             move.w  #$1, ($5a,A2)
032778: 4A2D3B48                 tst.b   ($3b48,A5)
03277C: 6B20                     bmi     $3279e
03277E: 536A0058                 subq.w  #1, ($58,A2)
032782: 6B0000C4                 bmi     $32848
032786: 4EBA0184                 jsr     ($184,PC) ; ($3290c)
03278A: 4EBA0198                 jsr     ($198,PC) ; ($32924)
03278E: 4EBA0124                 jsr     ($124,PC) ; ($328b4)
032792: 3F3C0001                 move.w  #$1, -(A7)
032796: 4EB80974                 jsr     $974.w
03279A: 544F                     addq.w  #2, A7
03279C: 60DA                     bra     $32778
03279E: 357C00030058             move.w  #$3, ($58,A2)
0327A4: 357C0001005A             move.w  #$1, ($5a,A2)
0327AA: 082A00060001             btst    #$6, ($1,A2)
0327B0: 67000096                 beq     $32848
0327B4: 536A0058                 subq.w  #1, ($58,A2)
0327B8: 6B3C                     bmi     $327f6
0327BA: 4EBA014A                 jsr     ($14a,PC) ; ($32906)
0327BE: 4EBA0164                 jsr     ($164,PC) ; ($32924)
0327C2: 302A005E                 move.w  ($5e,A2), D0
0327C6: 06000010                 addi.b  #$10, D0
0327CA: EA08                     lsr.b   #5, D0
0327CC: 4CBB0003052000C4         movem.w ($c4,PC,D0.w*4), D0-D1
0327D4: D06A0006                 add.w   ($6,A2), D0
0327D8: D26A0008                 add.w   ($8,A2), D1
0327DC: 342A000A                 move.w  ($a,A2), D2
0327E0: 06420120                 addi.w  #$120, D2
0327E4: 48AD00073B4E             movem.w D0-D2, ($3b4e,A5)
0327EA: 3F3C0001                 move.w  #$1, -(A7)
0327EE: 4EB80974                 jsr     $974.w
0327F2: 544F                     addq.w  #2, A7
0327F4: 60B4                     bra     $327aa
0327F6: 4A6A008A                 tst.w   ($8a,A2)
0327FA: 672C                     beq     $32828
0327FC: 302A005C                 move.w  ($5c,A2), D0
032800: 4EB9000303BA             jsr     $303ba.l
032806: 082A00040029             btst    #$4, ($29,A2)
03280C: 670A                     beq     $32818
03280E: 7240                     moveq   #$40, D1
032810: 243CFFF40000             move.l  #$fff40000, D2
032816: 6008                     bra     $32820
032818: 7242                     moveq   #$42, D1
03281A: 243C00170000             move.l  #$170000, D2
032820: 4EB90002AFA6             jsr     $2afa6.l
032826: 6020                     bra     $32848
032828: 302A005C                 move.w  ($5c,A2), D0
03282C: 082A00050029             btst    #$5, ($29,A2)
032832: 6708                     beq     $3283c
032834: 323C0500                 move.w  #$500, D1
032838: 7422                     moveq   #$22, D2
03283A: 6006                     bra     $32842
03283C: 323C0900                 move.w  #$900, D1
032840: 742A                     moveq   #$2a, D2
032842: 4EB90002B0E2             jsr     $2b0e2.l
032848: 357C00040058             move.w  #$4, ($58,A2)
03284E: 536A0058                 subq.w  #1, ($58,A2)
032852: 6B14                     bmi     $32868
032854: 4EBA00B0                 jsr     ($b0,PC) ; ($32906)
032858: 4EBA00CA                 jsr     ($ca,PC) ; ($32924)
03285C: 3F3C0001                 move.w  #$1, -(A7)
032860: 4EB80974                 jsr     $974.w
032864: 544F                     addq.w  #2, A7
032866: 60E6                     bra     $3284e
032868: 357C00080058             move.w  #$8, ($58,A2)
03286E: 357C0002005A             move.w  #$2, ($5a,A2)
032874: 426A0004                 clr.w   ($4,A2)
032878: 08D20007                 bset    #$7, (A2)
03287C: 536A0058                 subq.w  #1, ($58,A2)
032880: 6B000666                 bmi     $32ee8
032884: 4EBA009E                 jsr     ($9e,PC) ; ($32924)
032888: 3F3C0001                 move.w  #$1, -(A7)
03288C: 4EB80974                 jsr     $974.w
032890: 544F                     addq.w  #2, A7
032892: 60E8                     bra     $3287c

; Code interval begins at 0x032ee8
032EE8: 426A0058                 clr.w   ($58,A2)
032EEC: 47FA0042                 lea     ($42,PC) ; ($32f30), A3
032EF0: 7A00                     moveq   #$0, D5
032EF2: 536A0058                 subq.w  #1, ($58,A2)
032EF6: 6A08                     bpl     $32f00
032EF8: 355B0058                 move.w  (A3)+, ($58,A2)
032EFC: 6B28                     bmi     $32f26
032EFE: 3A1B                     move.w  (A3)+, D5
032F00: 3005                     move.w  D5, D0
032F02: E748                     lsl.w   #3, D0
032F04: 0C450002                 cmpi.w  #$2, D5
032F08: 6406                     bcc     $32f10
032F0A: 06401044                 addi.w  #$1044, D0
032F0E: 6004                     bra     $32f14
032F10: 06400F7C                 addi.w  #$f7c, D0
032F14: 4EB90001796E             jsr     $1796e.l
032F1A: 3F3C0001                 move.w  #$1, -(A7)
032F1E: 4EB80974                 jsr     $974.w
032F22: 544F                     addq.w  #2, A7
032F24: 60CC                     bra     $32ef2
032F26: 08920007                 bclr    #$7, (A2)
032F2A: 08920005                 bclr    #$5, (A2)
032F2E: 4E75                     rts

; ROM DATA 0x032f30..0x032f42 exclusive: Shared get-up count/pose pairs19/0,9/1,5/2,9/3,ffff:20+10+6+10 draws
; SHA256 d40b50fa6d81d293bc38dade5e8db52671c978f64d8a9656b3d41fc36f8be99a
032F30: 00130000000900010005000200090003 dc.w $0013, $0000, $0009, $0001, $0005, $0002, $0009, $0003
032F40: FFFF                             dc.w $FFFF

; Snelle bal ontvangen en terug naar normale speler
; C: logic/recovered_contact.c :: powergoal_receive_player_tick
; Contract: coroutine; source SHA256: 42db3d19bcdda2055b1d6e4dfd13c629673bc3de716a995d0efef9a57e3b1859
; Program SHA256: 3e8f8cfb966374c0941b50931986ef3ab346eab99a86c07e055c1386a4e9ed2d
; Entries: 0x0168d6, 0x016994
; Volgorde en tien updates van de gewone ontvangst zijn behouden. Andere pending reacties stoppen bij hun oorspronkelijke handler.
; Validation: build/pwrgoal/contact/validation.json [historical attestation only; original execution not repeated]
;

; Code interval begins at 0x0168d6
0168D6: 0052C000                 ori.w   #$c000, (A2)
0168DA: 302A003C                 move.w  ($3c,A2), D0
0168DE: 720F                     moveq   #$f, D1
0168E0: D040                     add.w   D0, D0
0168E2: 655A                     bcs     $1693e
0168E4: 51C9FFFA                 dbra    D1, $168e0
0168E8: 4A6A003C                 tst.w   ($3c,A2)
0168EC: 66E8                     bne     $168d6
0168EE: 02523FFF                 andi.w  #$3fff, (A2)
0168F2: 487AFFE2                 pea     (-$1e,PC) ; ($168d6)
0168F6: 4EB80B7E                 jsr     $b7e.w
0168FA: 584F                     addq.w  #4, A7
0168FC: 4E75                     rts

; Code interval begins at 0x01693e
01693E: 48E7C000                 movem.l D0-D1, -(A7)
016942: 4EBB1521FFBA             jsr     ([-$46,PC,D1.w*4])
016948: 4CDF0003                 movem.l (A7)+, D0-D1
01694C: 6092                     bra     $168e0

; Code interval begins at 0x016994
016994: 487AFF40                 pea     (-$c0,PC) ; ($168d6)
016998: 4EB80B7E                 jsr     $b7e.w
01699C: 584F                     addq.w  #4, A7
01699E: 08920007                 bclr    #$7, (A2)
0169A2: 08AA0001003D             bclr    #$1, ($3d,A2)
0169A8: 426A0088                 clr.w   ($88,A2)
0169AC: 426A0004                 clr.w   ($4,A2)
0169B0: 3B6A005E3B68             move.w  ($5e,A2), ($3b68,A5)
0169B6: 3B7CFFFC3B74             move.w  #$fffc, ($3b74,A5)
0169BC: 3B7C00023B6A             move.w  #$2, ($3b6a,A5)
0169C2: 3B6A00063B4E             move.w  ($6,A2), ($3b4e,A5)
0169C8: 3B6A00083B50             move.w  ($8,A2), ($3b50,A5)
0169CE: 302A005E                 move.w  ($5e,A2), D0
0169D2: 06000010                 addi.b  #$10, D0
0169D6: EA48                     lsr.w   #5, D0
0169D8: 0240000F                 andi.w  #$f, D0
0169DC: 323B0496                 move.w  (-$6a,PC,D0.w*4), D1
0169E0: D36D3B4E                 add.w   D1, ($3b4e,A5)
0169E4: 323B0490                 move.w  (-$70,PC,D0.w*4), D1
0169E8: D36D3B50                 add.w   D1, ($3b50,A5)
0169EC: 082A00040029             btst    #$4, ($29,A2)
0169F2: 6708                     beq     $169fc
0169F4: 082A00050029             btst    #$5, ($29,A2)
0169FA: 6610                     bne     $16a0c
0169FC: 102A0029                 move.b  ($29,A2), D0
016A00: 0200000F                 andi.b  #$f, D0
016A04: 0C00000F                 cmpi.b  #$f, D0
016A08: 6600E19E                 bne     $14ba8
016A0C: 08ED00033B48             bset    #$3, ($3b48,A5)
016A12: 3F3C006B                 move.w  #$6b, -(A7)
016A16: 4EB81886                 jsr     $1886.w
016A1A: 548F                     addq.l  #2, A7
016A1C: 0C6D00C03B52             cmpi.w  #$c0, ($3b52,A5)
016A22: 6D0E                     blt     $16a32
016A24: 49F900016A8E             lea     $16a8e.l, A4
016A2A: 43F900016A96             lea     $16a96.l, A1
016A30: 6008                     bra     $16a3a
016A32: 49FA0068                 lea     ($68,PC) ; ($16a9c), A4
016A36: 43FA006C                 lea     ($6c,PC) ; ($16aa4), A1
016A3A: 47FAFF30                 lea     (-$d0,PC) ; ($1696c), A3
016A3E: 3C1C                     move.w  (A4)+, D6
016A40: 7A00                     moveq   #$0, D5
016A42: 3E11                     move.w  (A1), D7
016A44: 4A47                     tst.w   D7
016A46: 6706                     beq     $16a4e
016A48: 5347                     subq.w  #1, D7
016A4A: 5045                     addq.w  #8, D5
016A4C: 60F6                     bra     $16a44
016A4E: 4CAA000C0006             movem.w ($6,A2), D2-D3
016A54: 48E70040                 movem.l A1, -(A7)
016A58: 6100090E                 bsr     $17368
016A5C: 4CDF0200                 movem.l (A7)+, A1
016A60: 4A6D3B52                 tst.w   ($3b52,A5)
016A64: 6706                     beq     $16a6c
016A66: 4EB90002ADCC             jsr     $2adcc.l
016A6C: 3F3C0001                 move.w  #$1, -(A7)
016A70: 4EB80974                 jsr     $974.w
016A74: 544F                     addq.w  #2, A7
016A76: 51CEFFC8                 dbra    D6, $16a40
016A7A: 5489                     addq.l  #2, A1
016A7C: 3C1C                     move.w  (A4)+, D6
016A7E: 6AC0                     bpl     $16a40
016A80: 426A0088                 clr.w   ($88,A2)
016A84: 08AD00033B48             bclr    #$3, ($3b48,A5)
016A8A: 4EFAE11C                 jmp     (-$1ee4,PC) ; ($14ba8)

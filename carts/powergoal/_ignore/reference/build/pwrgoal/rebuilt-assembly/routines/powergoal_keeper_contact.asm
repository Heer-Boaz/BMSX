; Keepercontact en clearancegrenzen
; C: logic/recovered_keeper.c :: powergoal_keeper_contact
; Contract: reconstructed; source SHA256: b9b299f47393b81cebb027d62a198fb2f8cb8850df856cbfa2a0b32834f878aa
; Program SHA256: 3e8f8cfb966374c0941b50931986ef3ab346eab99a86c07e055c1386a4e9ed2d
; Entries: 0x0213aa
; 
; Validation: build/pwrgoal/keeper/validation.json [historical attestation only; original execution not repeated]
;

; Code interval begins at 0x0213aa
0213AA: 4CAD001C3B4E             movem.w ($3b4e,A5), D2-D4
0213B0: 43FA0142                 lea     ($142,PC) ; ($214f4), A1
0213B4: 357C022000F2             move.w  #$220, ($f2,A2)
0213BA: 4A6D3B48                 tst.w   ($3b48,A5)
0213BE: 6B1E                     bmi     $213de
0213C0: 5089                     addq.l  #8, A1
0213C2: 0C6D00283B6A             cmpi.w  #$28, ($3b6a,A5)
0213C8: 6302                     bls     $213cc
0213CA: 5089                     addq.l  #8, A1
0213CC: 6010                     bra     $213de

; Code interval begins at 0x0213de
0213DE: 422E0035                 clr.b   ($35,A6)
0213E2: 4A6D0090                 tst.w   ($90,A5)
0213E6: 66000108                 bne     $214f0
0213EA: 082D00003B48             btst    #$0, ($3b48,A5)
0213F0: 660000FE                 bne     $214f0
0213F4: 08120005                 btst    #$5, (A2)
0213F8: 660000F6                 bne     $214f0
0213FC: 4A2D0126                 tst.b   ($126,A5)
021400: 660000EE                 bne     $214f0
021404: 082D00073B48             btst    #$7, ($3b48,A5)
02140A: 660000E4                 bne     $214f0
02140E: 082A00060001             btst    #$6, ($1,A2)
021414: 660000DA                 bne     $214f0
021418: 3204                     move.w  D4, D1
02141A: 926A000A                 sub.w   ($a,A2), D1
02141E: 926A00F2                 sub.w   ($f2,A2), D1
021422: 6C0000CC                 bge     $214f0
021426: 3202                     move.w  D2, D1
021428: 926A0006                 sub.w   ($6,A2), D1
02142C: D251                     add.w   (A1), D1
02142E: 92690002                 sub.w   ($2,A1), D1
021432: 640000BC                 bcc     $214f0
021436: 3203                     move.w  D3, D1
021438: 926A0008                 sub.w   ($8,A2), D1
02143C: D2690004                 add.w   ($4,A1), D1
021440: 92690006                 sub.w   ($6,A1), D1
021444: 640000AA                 bcc     $214f0
021448: E9ED00413B48             bfextu  ($3b48,A5) {1:1}, D0; (2+)
02144E: E9D211C1                 bfextu  (A2) {7:1}, D1; (2+)
021452: 9240                     sub.w   D0, D1
021454: 6706                     beq     $2145c
021456: 7000                     moveq   #$0, D0
021458: 5340                     subq.w  #1, D0
02145A: 4E75                     rts
02145C: 0C6D00603B52             cmpi.w  #$60, ($3b52,A5)
021462: 6E08                     bgt     $2146c
021464: 0C6D00383B6A             cmpi.w  #$38, ($3b6a,A5)
02146A: 6D38                     blt     $214a4
02146C: 3F3C006B                 move.w  #$6b, -(A7)
021470: 4EB81886                 jsr     $1886.w
021474: 548F                     addq.l  #2, A7
021476: 2B4A1B8E                 move.l  A2, ($1b8e,A5)
02147A: 08AA00060001             bclr    #$6, ($1,A2)
021480: 08AD00073B48             bclr    #$7, ($3b48,A5)
021486: 08D20005                 bset    #$5, (A2)
02148A: 302D3B68                 move.w  ($3b68,A5), D0
02148E: 06000080                 addi.b  #-$80, D0
021492: 323C0100                 move.w  #$100, D1
021496: 343C0010                 move.w  #$10, D2
02149A: 4EB90002B0F0             jsr     $2b0f0.l
0214A0: 7000                     moveq   #$0, D0
0214A2: 4E75                     rts
0214A4: 1D7C00010035             move.b  #$1, ($35,A6)
0214AA: 2B4A1B8E                 move.l  A2, ($1b8e,A5)
0214AE: 266D1B8A                 movea.l ($1b8a,A5), A3
0214B2: 08AB00060001             bclr    #$6, ($1,A3)
0214B8: 08AA00060001             bclr    #$6, ($1,A2)
0214BE: 08AD00073B48             bclr    #$7, ($3b48,A5)
0214C4: 08D20005                 bset    #$5, (A2)
0214C8: 08120000                 btst    #$0, (A2)
0214CC: 6704                     beq     $214d2
0214CE: 7000                     moveq   #$0, D0
0214D0: 6004                     bra     $214d6
0214D2: 303C0080                 move.w  #$80, D0
0214D6: 3F3C007C                 move.w  #$7c, -(A7)
0214DA: 4EB81886                 jsr     $1886.w
0214DE: 548F                     addq.l  #2, A7
0214E0: 323C1800                 move.w  #$1800, D1
0214E4: 343C0040                 move.w  #$40, D2
0214E8: 4EB90002B01E             jsr     $2b01e.l
0214EE: 4E75                     rts
0214F0: 7000                     moveq   #$0, D0
0214F2: 4E75                     rts

; ROM DATA 0x0214f4..0x02150c exclusive: Drie originele contactrechthoeken: X-offset/breedte/Y-offset/hoogte
; SHA256 21802b40507e998cca1dbc92addb8f0ad63efefd281fe1a3b6ba4f5ec3a8ea6d
0214F4: 006000C1006000C100A0014100980131 dc.w $0060, $00C1, $0060, $00C1, $00A0, $0141, $0098, $0131
021504: 007800F1007000E1                 dc.w $0078, $00F1, $0070, $00E1

; Balbezit en bezitsgeschiedenis
; C: logic/recovered_ball_control.c :: powergoal_claim_ball
; Contract: reconstructed; source SHA256: f81182cc7e62442b352a138064c1beb8fe39c61b0b2d22f0a573c9c07a3ee21f
; Program SHA256: 3e8f8cfb966374c0941b50931986ef3ab346eab99a86c07e055c1386a4e9ed2d
; Entries: 0x0068c8, 0x02b22a
; 
; Validation: build/pwrgoal/ball-control/validation.json [historical attestation only; original execution not repeated]
;

; Code interval begins at 0x0068c8
0068C8: 48E780C0                 movem.l D0/A0-A1, -(A7)
0068CC: 41ED0118                 lea     ($118,A5), A0
0068D0: 43E80004                 lea     ($4,A0), A1
0068D4: 701E                     moveq   #$1e, D0
0068D6: 2320                     move.l  -(A0), -(A1)
0068D8: 51C8FFFC                 dbra    D0, $68d6
0068DC: 208A                     move.l  A2, (A0)
0068DE: 4CDF0301                 movem.l (A7)+, D0/A0-A1
0068E2: 4E75                     rts

; Code interval begins at 0x02b22a
02B22A: 7000                     moveq   #$0, D0
02B22C: 4A6D3B48                 tst.w   ($3b48,A5)
02B230: 6A12                     bpl     $2b244
02B232: B5ED1B8A                 cmpa.l  ($1b8a,A5), A2
02B236: 674C                     beq     $2b284
02B238: 70FF                     moveq   #-$1, D0
02B23A: 206D1B8A                 movea.l ($1b8a,A5), A0
02B23E: 08A800060001             bclr    #$6, ($1,A0)
02B244: 022D00873B48             andi.b  #$87, ($3b48,A5)
02B24A: 08ED00073B48             bset    #$7, ($3b48,A5)
02B250: 08120000                 btst    #$0, (A2)
02B254: 6706                     beq     $2b25c
02B256: 08ED00063B48             bset    #$6, ($3b48,A5)
02B25C: 08EA00060001             bset    #$6, ($1,A2)
02B262: 2B4A1B8A                 move.l  A2, ($1b8a,A5)
02B266: 4EB9000068C8             jsr     $68c8.l
02B26C: 2B4A1B8E                 move.l  A2, ($1b8e,A5)
02B270: 3B7CFFFF3B86             move.w  #$ffff, ($3b86,A5)
02B276: 3B7CFFFF1B88             move.w  #$ffff, ($1b88,A5)
02B27C: 426D3B84                 clr.w   ($3b84,A5)
02B280: 51ED3BCA                 sf      ($3bca,A5)
02B284: 4A40                     tst.w   D0
02B286: 4E75                     rts

; Nabije bezittende speler: contactreactie en callback
; C: logic/recovered_ground_action.c :: powergoal_ground_action_nearest
; Contract: reconstructed; source SHA256: 31d6f418c3da6c79924e52e10a55aea9d38cd69bf7d04383cf419385c5f92d93
; Program SHA256: 3e8f8cfb966374c0941b50931986ef3ab346eab99a86c07e055c1386a4e9ed2d
; Entries: 0x0051b6
; Gebruikt de reeds bijgewerkte nearestactorvelden+78/+7a/+7e/+80. Hoogte0, balbezit en vrij+1bit5 zijn vereist. Positieve hitkind draait de doelactor; negatieve hitkind bewaart facing. Zet c000, reactiebit en aanvallerpointer, daarna oorspronkelijke callbackID. Alternatieve ingang51ce is niet deel van deze publieke functie.
; Validation: build/pwrgoal/ground-action/validation.json [historical attestation only; original execution not repeated]
;

; Code interval begins at 0x0051b6
0051B6: 3240                     movea.w D0, A1
0051B8: 4EBA0060                 jsr     ($60,PC) ; ($521a)
0051BC: 6758                     beq     $5216
0051BE: 4A68000A                 tst.w   ($a,A0)
0051C2: 6652                     bne     $5216
0051C4: 082800060001             btst    #$6, ($1,A0)
0051CA: 660A                     bne     $51d6
0051CC: 6048                     bra     $5216

; Code interval begins at 0x0051d6
0051D6: 082800050001             btst    #$5, ($1,A0)
0051DC: 6638                     bne     $5216
0051DE: 3009                     move.w  A1, D0
0051E0: 6B10                     bmi     $51f2
0051E2: 322A005E                 move.w  ($5e,A2), D1
0051E6: 3141005C                 move.w  D1, ($5c,A0)
0051EA: 06010080                 addi.b  #-$80, D1
0051EE: 3141005E                 move.w  D1, ($5e,A0)
0051F2: 0050C000                 ori.w   #$c000, (A0)
0051F6: 3228003C                 move.w  ($3c,A0), D1
0051FA: 02407FFF                 andi.w  #$7fff, D0
0051FE: 01C1                     bset    D0, D1
005200: 3141003C                 move.w  D1, ($3c,A0)
005204: 214A0082                 move.l  A2, ($82,A0)
005208: 3F280022                 move.w  ($22,A0), -(A7)
00520C: 4EB80B8A                 jsr     $b8a.w
005210: 544F                     addq.w  #2, A7
005212: 70FF                     moveq   #-$1, D0
005214: 4E75                     rts
005216: 7000                     moveq   #$0, D0
005218: 4E75                     rts
00521A: 4A6A0078                 tst.w   ($78,A2)
00521E: 6B2C                     bmi     $524c
005220: 3041                     movea.w D1, A0
005222: 302A007E                 move.w  ($7e,A2), D0
005226: 906A005E                 sub.w   ($5e,A2), D0
00522A: 322A0080                 move.w  ($80,A2), D1
00522E: 4EB82062                 jsr     $2062.w
005232: 9048                     sub.w   A0, D0
005234: D042                     add.w   D2, D0
005236: D442                     add.w   D2, D2
005238: B042                     cmp.w   D2, D0
00523A: 6210                     bhi     $524c
00523C: D243                     add.w   D3, D1
00523E: D643                     add.w   D3, D3
005240: B243                     cmp.w   D3, D1
005242: 6208                     bhi     $524c
005244: 206A007A                 movea.l ($7a,A2), A0
005248: 70FF                     moveq   #-$1, D0
00524A: 4E75                     rts
00524C: 7000                     moveq   #$0, D0
00524E: 4E75                     rts

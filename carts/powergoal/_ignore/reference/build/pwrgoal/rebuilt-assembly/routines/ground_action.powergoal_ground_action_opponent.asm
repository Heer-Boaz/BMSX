; Nabije balbezitter: oorspronkelijke reactiekeuze
; C: logic/recovered_ground_action.c :: powergoal_ground_action_opponent
; Contract: reconstructed; source SHA256: 31d6f418c3da6c79924e52e10a55aea9d38cd69bf7d04383cf419385c5f92d93
; Program SHA256: 3e8f8cfb966374c0941b50931986ef3ab346eab99a86c07e055c1386a4e9ed2d
; Entries: 0x015ba4
; Andere teamzijde, hoeksymmetrisch venster en signed afstand<=384 via bestaande oudere4ea8-geometrie. Originele bytegewijze statoptellingen, ability3-bypass, teambonus en randomstate kiezen actor+60=2000,3 of1/2. Bij3/1/2 zet actor+97=ff en verhindert daardoor herhaling. De gevraagde doelactorreactie wordt hier niet uitgevoerd.
; Validation: build/pwrgoal/ground-action/validation.json [historical attestation only; original execution not repeated]
;

; Code interval begins at 0x001fbe
001FBE: 302DE860                 move.w  (-$17a0,A5), D0
001FC2: 0A409630                 eori.w  #$9630, D0
001FC6: 04406553                 subi.w  #$6553, D0
001FCA: E558                     rol.w   #2, D0
001FCC: 3B40E860                 move.w  D0, (-$17a0,A5)
001FD0: 4E75                     rts

; Code interval begins at 0x015ba4
015BA4: 4A6A0096                 tst.w   ($96,A2)
015BA8: 663E                     bne     $15be8
015BAA: 206D1B8A                 movea.l ($1b8a,A5), A0
015BAE: 3012                     move.w  (A2), D0
015BB0: 3210                     move.w  (A0), D1
015BB2: B340                     eor.w   D1, D0
015BB4: 08000008                 btst    #$8, D0
015BB8: 672E                     beq     $15be8
015BBA: 30280006                 move.w  ($6,A0), D0
015BBE: 32280008                 move.w  ($8,A0), D1
015BC2: 906A0006                 sub.w   ($6,A2), D0
015BC6: 926A0008                 sub.w   ($8,A2), D1
015BCA: 4EB900004EA8             jsr     $4ea8.l
015BD0: 902A005F                 sub.b   ($5f,A2), D0
015BD4: 06000018                 addi.b  #$18, D0
015BD8: 0C000030                 cmpi.b  #$30, D0
015BDC: 620A                     bhi     $15be8
015BDE: 0C410180                 cmpi.w  #$180, D1
015BE2: 6E04                     bgt     $15be8
015BE4: 61000004                 bsr     $15bea
015BE8: 4E75                     rts
015BEA: 206D1B8A                 movea.l ($1b8a,A5), A0
015BEE: 4A680088                 tst.w   ($88,A0)
015BF2: 6602                     bne     $15bf6
015BF4: 4E75                     rts
015BF6: 4A68006E                 tst.w   ($6e,A0)
015BFA: 6B0E                     bmi     $15c0a
015BFC: 3028006E                 move.w  ($6e,A0), D0
015C00: 0C75000303201FF6         cmpi.w  #$3, ($1ff6,A5,D0.w*2)
015C08: 6750                     beq     $15c5a
015C0A: 102DE860                 move.b  (-$17a0,A5), D0
015C0E: 02400003                 andi.w  #$3, D0
015C12: 12280047                 move.b  ($47,A0), D1
015C16: D2280048                 add.b   ($48,A0), D1
015C1A: E209                     lsr.b   #1, D1
015C1C: 102DE861                 move.b  (-$179f,A5), D0
015C20: 0240000F                 andi.w  #$f, D0
015C24: D02A004B                 add.b   ($4b,A2), D0
015C28: D02A0048                 add.b   ($48,A2), D0
015C2C: E208                     lsr.b   #1, D0
015C2E: 4A30016200660016         tst.b   ([$66,A0],$16)
015C36: 6702                     beq     $15c3a
015C38: 5641                     addq.w  #3, D1
015C3A: 4A32016200660016         tst.b   ([$66,A2],$16)
015C42: 6702                     beq     $15c46
015C44: 5A40                     addq.w  #5, D0
015C46: B200                     cmp.b   D0, D1
015C48: 6508                     bcs     $15c52
015C4A: 082D0000E861             btst    #$0, (-$179f,A5)
015C50: 6708                     beq     $15c5a
015C52: 317C20000060             move.w  #$2000, ($60,A0)
015C58: 4E75                     rts
015C5A: 1028005F                 move.b  ($5f,A0), D0
015C5E: 902A005F                 sub.b   ($5f,A2), D0
015C62: 06000098                 addi.b  #-$68, D0
015C66: 0C000030                 cmpi.b  #$30, D0
015C6A: 620C                     bhi     $15c78
015C6C: 317C00030060             move.w  #$3, ($60,A0)
015C72: 50EA0097                 st      ($97,A2)
015C76: 4E75                     rts
015C78: 4EB900001FBE             jsr     $1fbe.l
015C7E: 302DE860                 move.w  (-$17a0,A5), D0
015C82: 02400001                 andi.w  #$1, D0
015C86: 5240                     addq.w  #1, D0
015C88: 31400060                 move.w  D0, ($60,A0)
015C8C: 50EA0097                 st      ($97,A2)
015C90: 4E75                     rts

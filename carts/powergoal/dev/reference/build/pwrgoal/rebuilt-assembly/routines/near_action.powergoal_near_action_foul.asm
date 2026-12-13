; Original viewport/world/referee-angle/distance checks, team-conditioned RNG, penalty flags and match-state3/wake21
; C: logic/recovered_near_action.c :: powergoal_near_action_foul
; Contract: helper; source SHA256: 4429698a9f04785ce64fb2b304fb19b409409a54e07643fe90d8ed020d71b4c6
; Program SHA256: 3e8f8cfb966374c0941b50931986ef3ab346eab99a86c07e055c1386a4e9ed2d
; Entries: 0x005514, 0x007d64, 0x007d98
; Original viewport/world/referee-angle/distance checks, team-conditioned RNG, penalty flags and match-state3/wake21. Calls existing exact4ea8 geometry.
; Validation: build/pwrgoal/near-action/validation.json [historical attestation only; original execution not repeated]
;

; Code interval begins at 0x001fbe
001FBE: 302DE860                 move.w  (-$17a0,A5), D0
001FC2: 0A409630                 eori.w  #$9630, D0
001FC6: 04406553                 subi.w  #$6553, D0
001FCA: E558                     rol.w   #2, D0
001FCC: 3B40E860                 move.w  D0, (-$17a0,A5)
001FD0: 4E75                     rts

; Code interval begins at 0x005514
005514: 4A6D0090                 tst.w   ($90,A5)
005518: 6614                     bne     $552e
00551A: 426D06EA                 clr.w   ($6ea,A5)
00551E: 3B400090                 move.w  D0, ($90,A5)
005522: 3F3C0021                 move.w  #$21, -(A7)
005526: 4EB80AEE                 jsr     $aee.w
00552A: 544F                     addq.w  #2, A7
00552C: 7000                     moveq   #$0, D0
00552E: 4E75                     rts

; Code interval begins at 0x007d64
007D64: 302B0006                 move.w  ($6,A3), D0
007D68: 6A0A                     bpl     $7d74
007D6A: 343C1C00                 move.w  #$1c00, D2
007D6E: 363C0800                 move.w  #$800, D3
007D72: 6008                     bra     $7d7c
007D74: 343CEC00                 move.w  #$ec00, D2
007D78: 363C0800                 move.w  #$800, D3
007D7C: D042                     add.w   D2, D0
007D7E: 9043                     sub.w   D3, D0
007D80: 6410                     bcc     $7d92
007D82: 302B0008                 move.w  ($8,A3), D0
007D86: 343CF900                 move.w  #$f900, D2
007D8A: 363C1200                 move.w  #$1200, D3
007D8E: D042                     add.w   D2, D0
007D90: 9043                     sub.w   D3, D0
007D92: 4E75                     rts
007D94: 70FF                     moveq   #-$1, D0
007D96: 4E75                     rts
007D98: 4A6D0090                 tst.w   ($90,A5)
007D9C: 66F6                     bne     $7d94
007D9E: 4A2D0126                 tst.b   ($126,A5)
007DA2: 66F0                     bne     $7d94
007DA4: 082D00003B48             btst    #$0, ($3b48,A5)
007DAA: 66E8                     bne     $7d94
007DAC: 082A00050001             btst    #$5, ($1,A2)
007DB2: 66E0                     bne     $7d94
007DB4: 302B004C                 move.w  ($4c,A3), D0
007DB8: 064000C0                 addi.w  #$c0, D0
007DBC: 04400180                 subi.w  #$180, D0
007DC0: 64D2                     bcc     $7d94
007DC2: 302B004E                 move.w  ($4e,A3), D0
007DC6: 06400050                 addi.w  #$50, D0
007DCA: 04400150                 subi.w  #$150, D0
007DCE: 64C4                     bcc     $7d94
007DD0: 302D3AF0                 move.w  ($3af0,A5), D0
007DD4: 064000C0                 addi.w  #$c0, D0
007DD8: 04400180                 subi.w  #$180, D0
007DDC: 64B6                     bcc     $7d94
007DDE: 302D3AF2                 move.w  ($3af2,A5), D0
007DE2: 06400040                 addi.w  #$40, D0
007DE6: 04400140                 subi.w  #$140, D0
007DEA: 64A8                     bcc     $7d94
007DEC: 4A2D0150                 tst.b   ($150,A5)
007DF0: 66A2                     bne     $7d94
007DF2: 302B0006                 move.w  ($6,A3), D0
007DF6: 06401C00                 addi.w  #$1c00, D0
007DFA: 04403800                 subi.w  #$3800, D0
007DFE: 6494                     bcc     $7d94
007E00: 302B0008                 move.w  ($8,A3), D0
007E04: 0640FD80                 addi.w  #-$280, D0
007E08: 04401B00                 subi.w  #$1b00, D0
007E0C: 6486                     bcc     $7d94
007E0E: 302B0006                 move.w  ($6,A3), D0
007E12: 906D3ACE                 sub.w   ($3ace,A5), D0
007E16: 322B0008                 move.w  ($8,A3), D1
007E1A: 926D3AD0                 sub.w   ($3ad0,A5), D1
007E1E: 4EB84EA8                 jsr     $4ea8.w
007E22: 0C410600                 cmpi.w  #$600, D1
007E26: 6E00FF6C                 bgt     $7d94
007E2A: 902D3AF5                 sub.b   ($3af5,A5), D0
007E2E: 4880                     ext.w   D0
007E30: 06400048                 addi.w  #$48, D0
007E34: 04400090                 subi.w  #$90, D0
007E38: 6400FF5A                 bcc     $7d94
007E3C: 0832000401620066005F     btst    #$4, ([$66,A2],$5f)
007E46: 670C                     beq     $7e54
007E48: 4EB81FBE                 jsr     $1fbe.w
007E4C: 0240003F                 andi.w  #$3f, D0
007E50: 6600FF42                 bne     $7d94
007E54: 51ED07A2                 sf      ($7a2,A5)
007E58: 426D06D6                 clr.w   ($6d6,A5)
007E5C: 4EBAFF06                 jsr     (-$fa,PC) ; ($7d64)
007E60: 6418                     bcc     $7e7a
007E62: 08120000                 btst    #$0, (A2)
007E66: 56C0                     sne     D0
007E68: 122A0006                 move.b  ($6,A2), D1
007E6C: B300                     eor.b   D1, D0
007E6E: 5AED07A2                 spl     ($7a2,A5)
007E72: 5AED06D6                 spl     ($6d6,A5)
007E76: 1B4107A3                 move.b  D1, ($7a3,A5)
007E7A: 4A6A006E                 tst.w   ($6e,A2)
007E7E: 6A04                     bpl     $7e84
007E80: 70FF                     moveq   #-$1, D0
007E82: 6004                     bra     $7e88
007E84: 202A006A                 move.l  ($6a,A2), D0
007E88: 2B400140                 move.l  D0, ($140,A5)
007E8C: 2B4A0144                 move.l  A2, ($144,A5)
007E90: 2B4B0148                 move.l  A3, ($148,A5)
007E94: 302B0006                 move.w  ($6,A3), D0
007E98: 3B40014C                 move.w  D0, ($14c,A5)
007E9C: 302B0008                 move.w  ($8,A3), D0
007EA0: 3B40014E                 move.w  D0, ($14e,A5)
007EA4: 7003                     moveq   #$3, D0
007EA6: 4EF85514                 jmp     $5514.w

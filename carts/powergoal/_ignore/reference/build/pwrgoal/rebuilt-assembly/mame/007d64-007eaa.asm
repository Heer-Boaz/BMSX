007D64: 302B 0006                move.w  ($6,A3), D0
007D68: 6A0A                     bpl     $7d74
007D6A: 343C 1C00                move.w  #$1c00, D2
007D6E: 363C 0800                move.w  #$800, D3
007D72: 6008                     bra     $7d7c
007D74: 343C EC00                move.w  #$ec00, D2
007D78: 363C 0800                move.w  #$800, D3
007D7C: D042                     add.w   D2, D0
007D7E: 9043                     sub.w   D3, D0
007D80: 6410                     bcc     $7d92
007D82: 302B 0008                move.w  ($8,A3), D0
007D86: 343C F900                move.w  #$f900, D2
007D8A: 363C 1200                move.w  #$1200, D3
007D8E: D042                     add.w   D2, D0
007D90: 9043                     sub.w   D3, D0
007D92: 4E75                     rts
007D94: 70FF                     moveq   #-$1, D0
007D96: 4E75                     rts
007D98: 4A6D 0090                tst.w   ($90,A5)
007D9C: 66F6                     bne     $7d94
007D9E: 4A2D 0126                tst.b   ($126,A5)
007DA2: 66F0                     bne     $7d94
007DA4: 082D 0000 3B48           btst    #$0, ($3b48,A5)
007DAA: 66E8                     bne     $7d94
007DAC: 082A 0005 0001           btst    #$5, ($1,A2)
007DB2: 66E0                     bne     $7d94
007DB4: 302B 004C                move.w  ($4c,A3), D0
007DB8: 0640 00C0                addi.w  #$c0, D0
007DBC: 0440 0180                subi.w  #$180, D0
007DC0: 64D2                     bcc     $7d94
007DC2: 302B 004E                move.w  ($4e,A3), D0
007DC6: 0640 0050                addi.w  #$50, D0
007DCA: 0440 0150                subi.w  #$150, D0
007DCE: 64C4                     bcc     $7d94
007DD0: 302D 3AF0                move.w  ($3af0,A5), D0
007DD4: 0640 00C0                addi.w  #$c0, D0
007DD8: 0440 0180                subi.w  #$180, D0
007DDC: 64B6                     bcc     $7d94
007DDE: 302D 3AF2                move.w  ($3af2,A5), D0
007DE2: 0640 0040                addi.w  #$40, D0
007DE6: 0440 0140                subi.w  #$140, D0
007DEA: 64A8                     bcc     $7d94
007DEC: 4A2D 0150                tst.b   ($150,A5)
007DF0: 66A2                     bne     $7d94
007DF2: 302B 0006                move.w  ($6,A3), D0
007DF6: 0640 1C00                addi.w  #$1c00, D0
007DFA: 0440 3800                subi.w  #$3800, D0
007DFE: 6494                     bcc     $7d94
007E00: 302B 0008                move.w  ($8,A3), D0
007E04: 0640 FD80                addi.w  #-$280, D0
007E08: 0440 1B00                subi.w  #$1b00, D0
007E0C: 6486                     bcc     $7d94
007E0E: 302B 0006                move.w  ($6,A3), D0
007E12: 906D 3ACE                sub.w   ($3ace,A5), D0
007E16: 322B 0008                move.w  ($8,A3), D1
007E1A: 926D 3AD0                sub.w   ($3ad0,A5), D1
007E1E: 4EB8 4EA8                jsr     $4ea8.w
007E22: 0C41 0600                cmpi.w  #$600, D1
007E26: 6E00 FF6C                bgt     $7d94
007E2A: 902D 3AF5                sub.b   ($3af5,A5), D0
007E2E: 4880                     ext.w   D0
007E30: 0640 0048                addi.w  #$48, D0
007E34: 0440 0090                subi.w  #$90, D0
007E38: 6400 FF5A                bcc     $7d94
007E3C: 0832 0004 0162 0066 005F btst    #$4, ([$66,A2],$5f)
007E46: 670C                     beq     $7e54
007E48: 4EB8 1FBE                jsr     $1fbe.w
007E4C: 0240 003F                andi.w  #$3f, D0
007E50: 6600 FF42                bne     $7d94
007E54: 51ED 07A2                sf      ($7a2,A5)
007E58: 426D 06D6                clr.w   ($6d6,A5)
007E5C: 4EBA FF06                jsr     (-$fa,PC) ; ($7d64)
007E60: 6418                     bcc     $7e7a
007E62: 0812 0000                btst    #$0, (A2)
007E66: 56C0                     sne     D0
007E68: 122A 0006                move.b  ($6,A2), D1
007E6C: B300                     eor.b   D1, D0
007E6E: 5AED 07A2                spl     ($7a2,A5)
007E72: 5AED 06D6                spl     ($6d6,A5)
007E76: 1B41 07A3                move.b  D1, ($7a3,A5)
007E7A: 4A6A 006E                tst.w   ($6e,A2)
007E7E: 6A04                     bpl     $7e84
007E80: 70FF                     moveq   #-$1, D0
007E82: 6004                     bra     $7e88
007E84: 202A 006A                move.l  ($6a,A2), D0
007E88: 2B40 0140                move.l  D0, ($140,A5)
007E8C: 2B4A 0144                move.l  A2, ($144,A5)
007E90: 2B4B 0148                move.l  A3, ($148,A5)
007E94: 302B 0006                move.w  ($6,A3), D0
007E98: 3B40 014C                move.w  D0, ($14c,A5)
007E9C: 302B 0008                move.w  ($8,A3), D0
007EA0: 3B40 014E                move.w  D0, ($14e,A5)
007EA4: 7003                     moveq   #$3, D0
007EA6: 4EF8 5514                jmp     $5514.w

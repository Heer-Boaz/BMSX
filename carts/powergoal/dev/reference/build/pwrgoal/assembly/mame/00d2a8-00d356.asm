00D2A8: 3B7C 0001 06D6      move.w  #$1, ($6d6,A5)
00D2AE: 426D 077A           clr.w   ($77a,A5)
00D2B2: 45ED 23C8           lea     ($23c8,A5), A2
00D2B6: 4A00                tst.b   D0
00D2B8: 6604                bne     $d2be
00D2BA: 45ED 2EC8           lea     ($2ec8,A5), A2
00D2BE: 5272 0162 0066 000E addq.w  #1, ([$66,A2],$e)
00D2C6: 343C 1BC0           move.w  #$1bc0, D2
00D2CA: 4A2D 06E6           tst.b   ($6e6,A5)
00D2CE: 6A06                bpl     $d2d6
00D2D0: 4442                neg.w   D2
00D2D2: 526D 077A           addq.w  #1, ($77a,A5)
00D2D6: 3B42 06E6           move.w  D2, ($6e6,A5)
00D2DA: 0C6D 1000 06E8      cmpi.w  #$1000, ($6e8,A5)
00D2E0: 6F06                ble     $d2e8
00D2E2: 363C 1D40           move.w  #$1d40, D3
00D2E6: 6008                bra     $d2f0
00D2E8: 363C 02C0           move.w  #$2c0, D3
00D2EC: 546D 077A           addq.w  #2, ($77a,A5)
00D2F0: 3B43 06E8           move.w  D3, ($6e8,A5)
00D2F4: 43D2                lea     (A2), A1
00D2F6: 3F3C 0001           move.w  #$1, -(A7)
00D2FA: 4EB8 0974           jsr     $974.w
00D2FE: 544F                addq.w  #2, A7
00D300: 4EB8 5070           jsr     $5070.w
00D304: 6FF0                ble     $d2f6
00D306: 2B48 06D8           move.l  A0, ($6d8,A5)
00D30A: 3F3C 0071           move.w  #$71, -(A7)
00D30E: 4EB8 1886           jsr     $1886.w
00D312: 548F                addq.l  #2, A7
00D314: 3F3C 001E           move.w  #$1e, -(A7)
00D318: 4EB8 0974           jsr     $974.w
00D31C: 544F                addq.w  #2, A7
00D31E: 2B48 012A           move.l  A0, ($12a,A5)
00D322: 08ED 0007 013E      bset    #$7, ($13e,A5)
00D328: 4EBA 00D6           jsr     ($d6,PC) ; ($d400)
00D32C: 08E8 0000 003D      bset    #$0, ($3d,A0)
00D332: 317C 0005 003E      move.w  #$5, ($3e,A0)
00D338: 3F28 0022           move.w  ($22,A0), -(A7)
00D33C: 4EB8 0B8A           jsr     $b8a.w
00D340: 544F                addq.w  #2, A7
00D342: 08ED 0001 3AC8      bset    #$1, ($3ac8,A5)
00D348: 3F3C 0024           move.w  #$24, -(A7)
00D34C: 4EB8 0B8A           jsr     $b8a.w
00D350: 544F                addq.w  #2, A7
00D352: 4EF8 0B18           jmp     $b18.w

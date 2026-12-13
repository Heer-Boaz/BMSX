00C5FC: 7E09                     moveq   #$9, D7
00C5FE: 0252 7FFF                andi.w  #$7fff, (A2)
00C602: 6728                     beq     $c62c
00C604: 002A 0001 003D           ori.b   #$1, ($3d,A2)
00C60A: 426A 003E                clr.w   ($3e,A2)
00C60E: 4EB9 0002 D662           jsr     $2d662.l
00C614: 48AA 0003 0006           movem.w D0-D1, ($6,A2)
00C61A: 426A 000A                clr.w   ($a,A2)
00C61E: 426A 0088                clr.w   ($88,A2)
00C622: 3F2A 0022                move.w  ($22,A2), -(A7)
00C626: 4EB8 0B8A                jsr     $b8a.w
00C62A: 544F                     addq.w  #2, A7
00C62C: 45EA 0100                lea     ($100,A2), A2
00C630: 51CF FFCC                dbra    D7, $c5fe
00C634: 4E75                     rts
00C636: 3F3C 0000                move.w  #$0, -(A7)
00C63A: 3F3C FFFF                move.w  #$ffff, -(A7)
00C63E: 3F3C 0017                move.w  #$17, -(A7)
00C642: 3F3C 002A                move.w  #$2a, -(A7)
00C646: 4EB8 1BE2                jsr     $1be2.w
00C64A: 508F                     addq.l  #8, A7
00C64C: 3F3C 0000                move.w  #$0, -(A7)
00C650: 3F3C FFFF                move.w  #$ffff, -(A7)
00C654: 3F3C 0017                move.w  #$17, -(A7)
00C658: 3F3C 00B8                move.w  #$b8, -(A7)
00C65C: 4EB8 1BE2                jsr     $1be2.w
00C660: 508F                     addq.l  #8, A7
00C662: 3F3C 0000                move.w  #$0, -(A7)
00C666: 3F3C FFFF                move.w  #$ffff, -(A7)
00C66A: 3F3C 0017                move.w  #$17, -(A7)
00C66E: 3F3C 00BE                move.w  #$be, -(A7)
00C672: 4EB8 1BE2                jsr     $1be2.w
00C676: 508F                     addq.l  #8, A7
00C678: 3F3C 0000                move.w  #$0, -(A7)
00C67C: 3F3C FFFF                move.w  #$ffff, -(A7)
00C680: 3F3C 0017                move.w  #$17, -(A7)
00C684: 3F3C 00BA                move.w  #$ba, -(A7)
00C688: 4EB8 1BE2                jsr     $1be2.w
00C68C: 508F                     addq.l  #8, A7
00C68E: 3F3C 0000                move.w  #$0, -(A7)
00C692: 3F3C FFFF                move.w  #$ffff, -(A7)
00C696: 3F3C 0017                move.w  #$17, -(A7)
00C69A: 3F3C 00B1                move.w  #$b1, -(A7)
00C69E: 4EB8 1BE2                jsr     $1be2.w
00C6A2: 508F                     addq.l  #8, A7
00C6A4: 203C 8B0F 0010           move.l  #$8b0f0010, D0
00C6AA: 4EB8 3AC0                jsr     $3ac0.w
00C6AE: 3F3C 0010                move.w  #$10, -(A7)
00C6B2: 4EB8 0974                jsr     $974.w
00C6B6: 544F                     addq.w  #2, A7
00C6B8: 4EB8 3790                jsr     $3790.w
00C6BC: 246D 1B8A                movea.l ($1b8a,A5), A2
00C6C0: 4EB9 0002 B288           jsr     $2b288.l
00C6C6: 45ED 23C8                lea     ($23c8,A5), A2
00C6CA: 4EBA FF30                jsr     (-$d0,PC) ; ($c5fc)
00C6CE: 45ED 2EC8                lea     ($2ec8,A5), A2
00C6D2: 4EBA FF28                jsr     (-$d8,PC) ; ($c5fc)
00C6D6: 3BBC 000E 0162 1B8A 003E move.w  #$e, ([$1b8a,A5],$3e)
00C6E0: 3B7C 0000 3B4E           move.w  #$0, ($3b4e,A5)
00C6E6: 3B7C 1000 3B50           move.w  #$1000, ($3b50,A5)
00C6EC: 426D 3B52                clr.w   ($3b52,A5)
00C6F0: 426D 3B6A                clr.w   ($3b6a,A5)
00C6F4: 42AD 3B74                clr.l   ($3b74,A5)
00C6F8: 426D 3AC8                clr.w   ($3ac8,A5)
00C6FC: 426D 3AF8                clr.w   ($3af8,A5)
00C700: 3B7C 00C0 3AF4           move.w  #$c0, ($3af4,A5)
00C706: 3B7C 0000 3ACE           move.w  #$0, ($3ace,A5)
00C70C: 3B7C 1200 3AD0           move.w  #$1200, ($3ad0,A5)
00C712: 08ED 0000 3AC9           bset    #$0, ($3ac9,A5)
00C718: 3F3C 0024                move.w  #$24, -(A7)
00C71C: 4EB8 0B8A                jsr     $b8a.w
00C720: 544F                     addq.w  #2, A7
00C722: 50ED 06C6                st      ($6c6,A5)
00C726: 4EB8 2CDE                jsr     $2cde.w
00C72A: 4EB8 2CFE                jsr     $2cfe.w
00C72E: 4EB8 2D66                jsr     $2d66.w
00C732: 4EB8 2DBE                jsr     $2dbe.w
00C736: 4EB9 0002 C76A           jsr     $2c76a.l
00C73C: 4EB9 0000 8204           jsr     $8204.l
00C742: 3F3C 0025                move.w  #$25, -(A7)
00C746: 4EB8 09A2                jsr     $9a2.w
00C74A: 544F                     addq.w  #2, A7
00C74C: 426D 0162                clr.w   ($162,A5)
00C750: 3F3C 002B                move.w  #$2b, -(A7)
00C754: 4EB8 09A2                jsr     $9a2.w
00C758: 544F                     addq.w  #2, A7
00C75A: 3F3C 002C                move.w  #$2c, -(A7)
00C75E: 4EB8 09A2                jsr     $9a2.w
00C762: 544F                     addq.w  #2, A7
00C764: 3F3C 0007                move.w  #$7, -(A7)
00C768: 4EB8 09A2                jsr     $9a2.w
00C76C: 544F                     addq.w  #2, A7
00C76E: 4EB9 0000 D422           jsr     $d422.l
00C774: 3F3C 002A                move.w  #$2a, -(A7)
00C778: 4EB8 1A4E                jsr     $1a4e.w
00C77C: 548F                     addq.l  #2, A7
00C77E: 3F3C 00B8                move.w  #$b8, -(A7)
00C782: 4EB8 1A4E                jsr     $1a4e.w
00C786: 548F                     addq.l  #2, A7
00C788: 3F3C 00BE                move.w  #$be, -(A7)
00C78C: 4EB8 1A4E                jsr     $1a4e.w
00C790: 548F                     addq.l  #2, A7
00C792: 3F3C 00BA                move.w  #$ba, -(A7)
00C796: 4EB8 1A4E                jsr     $1a4e.w
00C79A: 548F                     addq.l  #2, A7
00C79C: 3F3C 00B1                move.w  #$b1, -(A7)
00C7A0: 4EB8 1A4E                jsr     $1a4e.w
00C7A4: 548F                     addq.l  #2, A7
00C7A6: 3F3C 0008                move.w  #$8, -(A7)
00C7AA: 4EB8 09A2                jsr     $9a2.w
00C7AE: 544F                     addq.w  #2, A7
00C7B0: 426D FC54                clr.w   (-$3ac,A5)
00C7B4: 426D 8144                clr.w   (-$7ebc,A5)
00C7B8: 3B7C 0080 FC56           move.w  #$80, (-$3aa,A5)
00C7BE: 3B7C 0080 813C           move.w  #$80, (-$7ec4,A5)
00C7C4: 426D FC2A                clr.w   (-$3d6,A5)
00C7C8: 3B7C 0100 FC2C           move.w  #$100, (-$3d4,A5)
00C7CE: 2B7C 0041 3B48 012A      move.l  #$413b48, ($12a,A5)
00C7D6: 3F3C 0008                move.w  #$8, -(A7)
00C7DA: 4EB8 0A80                jsr     $a80.w
00C7DE: 544F                     addq.w  #2, A7
00C7E0: 3F3C 0002                move.w  #$2, -(A7)
00C7E4: 4EB8 0974                jsr     $974.w
00C7E8: 544F                     addq.w  #2, A7
00C7EA: 3B7C 0002 0132           move.w  #$2, ($132,A5)
00C7F0: 4EB8 6EA0                jsr     $6ea0.w
00C7F4: 3F3C 0002                move.w  #$2, -(A7)
00C7F8: 4EB8 0974                jsr     $974.w
00C7FC: 544F                     addq.w  #2, A7
00C7FE: 4EB8 3790                jsr     $3790.w
00C802: 203C 0B0F 0010           move.l  #$b0f0010, D0
00C808: 4EB8 3AC0                jsr     $3ac0.w
00C80C: 4EB8 3B74                jsr     $3b74.w
00C810: 426D 06EA                clr.w   ($6ea,A5)
00C814: 6000 0116                bra     $c92c

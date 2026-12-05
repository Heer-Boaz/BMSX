00D458: 3F3C 0000      move.w  #$0, -(A7)
00D45C: 3F3C FFFF      move.w  #$ffff, -(A7)
00D460: 3F3C 0017      move.w  #$17, -(A7)
00D464: 3F3C 00BB      move.w  #$bb, -(A7)
00D468: 4EB8 1BE2      jsr     $1be2.w
00D46C: 508F           addq.l  #8, A7
00D46E: 3F3C 0000      move.w  #$0, -(A7)
00D472: 3F3C FFFF      move.w  #$ffff, -(A7)
00D476: 3F3C 0017      move.w  #$17, -(A7)
00D47A: 3F3C 001B      move.w  #$1b, -(A7)
00D47E: 4EB8 1BE2      jsr     $1be2.w
00D482: 508F           addq.l  #8, A7
00D484: 4EB8 3790      jsr     $3790.w
00D488: 203C 8B0F 0018 move.l  #$8b0f0018, D0
00D48E: 4EB8 3AC0      jsr     $3ac0.w
00D492: 4EB8 3B74      jsr     $3b74.w
00D496: 3F3C 0025      move.w  #$25, -(A7)
00D49A: 4EB8 09A2      jsr     $9a2.w
00D49E: 544F           addq.w  #2, A7
00D4A0: 426D 0162      clr.w   ($162,A5)
00D4A4: 426D 06DC      clr.w   ($6dc,A5)
00D4A8: 4EB8 2CFE      jsr     $2cfe.w
00D4AC: 4EB8 2DBE      jsr     $2dbe.w
00D4B0: 4EB9 0002 C76A jsr     $2c76a.l
00D4B6: 4EB9 0000 8204 jsr     $8204.l
00D4BC: 203C 0B0F 0018 move.l  #$b0f0018, D0
00D4C2: 4EF8 3AC0      jmp     $3ac0.w

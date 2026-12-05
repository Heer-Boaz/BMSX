; Family-specific signed vertical contact windows and real claim
; C: logic/recovered_high_ball.c :: contact
; Contract: factored-helper; source SHA256: 569a589854bca3ff059c59c713270952a9b4b805887d10e0abc690be6a500215
; Program SHA256: 3e8f8cfb966374c0941b50931986ef3ab346eab99a86c07e055c1386a4e9ed2d
; Entries: 0x031e42, 0x03219e
; Ballhighbytebit7 blocks contact; actor+72 is compared unsigned to f0. Family31c52 compares ballheight to actorheight and word-wrapped actorheight+260; family31f16 first adds20 then220, retaining signed CMP behavior at each step. Nonzero matchstate blocks the shared31bd6 claim. Successful2b22a is followed by ballbit3, speed0 and verticalvelocity0. The calling action requests body and conditional shadow before this helper.
; Validation: build/pwrgoal/high-ball/validation.json [historical attestation only; original execution not repeated]
;

; Code interval begins at 0x031bd6
031BD6: 4A6D0090                 tst.w   ($90,A5)
031BDA: 6614                     bne     $31bf0
031BDC: 4EB90002B22A             jsr     $2b22a.l
031BE2: 08ED00033B48             bset    #$3, ($3b48,A5)
031BE8: 426D3B6A                 clr.w   ($3b6a,A5)
031BEC: 42AD3B74                 clr.l   ($3b74,A5)
031BF0: 4E75                     rts

; Code interval begins at 0x031e42
031E42: 4A2D3B48                 tst.b   ($3b48,A5)
031E46: 6B00FDA8                 bmi     $31bf0
031E4A: 0C6A00F00072             cmpi.w  #$f0, ($72,A2)
031E50: 6200FD9E                 bhi     $31bf0
031E54: 302A000A                 move.w  ($a,A2), D0
031E58: B06D3B52                 cmp.w   ($3b52,A5), D0
031E5C: 6E00FD92                 bgt     $31bf0
031E60: 06400260                 addi.w  #$260, D0
031E64: B06D3B52                 cmp.w   ($3b52,A5), D0
031E68: 6D00FD86                 blt     $31bf0
031E6C: 6000FD68                 bra     $31bd6

; Code interval begins at 0x03219e
03219E: 4A2D3B48                 tst.b   ($3b48,A5)
0321A2: 6B00FA4C                 bmi     $31bf0
0321A6: 0C6A00F00072             cmpi.w  #$f0, ($72,A2)
0321AC: 6200FA42                 bhi     $31bf0
0321B0: 302A000A                 move.w  ($a,A2), D0
0321B4: 06400020                 addi.w  #$20, D0
0321B8: B06D3B52                 cmp.w   ($3b52,A5), D0
0321BC: 6E00FA32                 bgt     $31bf0
0321C0: 06400220                 addi.w  #$220, D0
0321C4: B06D3B52                 cmp.w   ($3b52,A5), D0
0321C8: 6D00FA26                 blt     $31bf0
0321CC: 6000FA08                 bra     $31bd6

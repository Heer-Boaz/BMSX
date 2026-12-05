; Hoogste pending reactie kiezen
; C: logic/recovered_match.c :: powergoal_match_dispatch_reaction
; Contract: partial; source SHA256: 2aedd8bd433889602df64d29d6e57cdbbd9456d11602c09dee7327cfdf12b3e6
; Program SHA256: 3e8f8cfb966374c0941b50931986ef3ab346eab99a86c07e055c1386a4e9ed2d
; Entries: 0x0055e0, 0x0168d6
; Stopt vóór de daadwerkelijk gekozen handler. De actiontabel is een apart ROM-datablok.
; Validation: build/pwrgoal/match/validation.json [historical attestation only; original execution not repeated]
;

; Code interval begins at 0x0055e0
0055E0: 08AA0000003D             bclr    #$0, ($3d,A2)
0055E6: 302A003E                 move.w  ($3e,A2), D0
0055EA: 4EFB0521FFA4             jmp     ([-$5c,PC,D0.w*4])

; Code interval begins at 0x0168d6
0168D6: 0052C000                 ori.w   #$c000, (A2)
0168DA: 302A003C                 move.w  ($3c,A2), D0
0168DE: 720F                     moveq   #$f, D1
0168E0: D040                     add.w   D0, D0
0168E2: 655A                     bcs     $1693e
0168E4: 51C9FFFA                 dbra    D1, $168e0
0168E8: 4A6A003C                 tst.w   ($3c,A2)
0168EC: 66E8                     bne     $168d6
0168EE: 02523FFF                 andi.w  #$3fff, (A2)
0168F2: 487AFFE2                 pea     (-$1e,PC) ; ($168d6)
0168F6: 4EB80B7E                 jsr     $b7e.w
0168FA: 584F                     addq.w  #4, A7
0168FC: 4E75                     rts

; Code interval begins at 0x01693e
01693E: 48E7C000                 movem.l D0-D1, -(A7)
016942: 4EBB1521FFBA             jsr     ([-$46,PC,D1.w*4])
016948: 4CDF0003                 movem.l (A7)+, D0-D1
01694C: 6092                     bra     $168e0

; ROM DATA 0x005590..0x0055e0 exclusive: Oorspronkelijke actionhandlerpointers
; SHA256 777d895b0f88f339463db73483b1ba7ccf2449129f43e656fd47cb7aaa25d142
005590: 00014BA80000DD900000E1DE0000E452 dc.l $00014BA8, $0000DD90, $0000E1DE, $0000E452
0055A0: 00010F0E0000E8100000EBB60000EF80 dc.l $00010F0E, $0000E810, $0000EBB6, $0000EF80
0055B0: 0000F3480000F550000103440001044E dc.l $0000F348, $0000F550, $00010344, $0001044E
0055C0: 0001058400010608000106BE0000FAA2 dc.l $00010584, $00010608, $000106BE, $0000FAA2
0055D0: 0000B3D20000B56C0000BA180000BC12 dc.l $0000B3D2, $0000B56C, $0000BA18, $0000BC12

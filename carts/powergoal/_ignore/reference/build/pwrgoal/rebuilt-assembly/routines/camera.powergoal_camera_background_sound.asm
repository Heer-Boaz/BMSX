; Originele geluids-/stateprefix van achtergrondservice8dec
; C: logic/recovered_camera.c :: powergoal_camera_background_sound
; Contract: reconstructed; source SHA256: 6e240d48d6e8876d0d73c282c1d92269d578e1fe1bd00950700f60ebff817137
; Program SHA256: 3e8f8cfb966374c0941b50931986ef3ab346eab99a86c07e055c1386a4e9ed2d
; Entries: 0x008d6a
; Keeps originalf7b5gate,033b/033c state, cameraaxis thresholds, ordered98/start or six stop requests. No synthesized ambience.
; Validation: build/pwrgoal/camera/validation.json [historical attestation only; original execution not repeated]
;

; Code interval begins at 0x008d6a
008D6A: 082D0004F7B5             btst    #$4, (-$84b,A5)
008D70: 675A                     beq     $8dcc
008D72: 4A2D033B                 tst.b   ($33b,A5)
008D76: 6756                     beq     $8dce
008D78: 41FAFFD0                 lea     (-$30,PC) ; ($8d4a), A0
008D7C: 7804                     moveq   #$4, D4
008D7E: 4A6DFC4A                 tst.w   (-$3b6,A5)
008D82: 6606                     bne     $8d8a
008D84: 322DFC54                 move.w  (-$3ac,A5), D1
008D88: 600C                     bra     $8d96
008D8A: 41E8000A                 lea     ($a,A0), A0
008D8E: 322DFC56                 move.w  (-$3aa,A5), D1
008D92: 6A02                     bpl     $8d96
008D94: 7200                     moveq   #$0, D1
008D96: 3418                     move.w  (A0)+, D2
008D98: 3602                     move.w  D2, D3
008D9A: D643                     add.w   D3, D3
008D9C: 3001                     move.w  D1, D0
008D9E: D042                     add.w   D2, D0
008DA0: 9043                     sub.w   D3, D0
008DA2: 54CCFFF2                 dbcc    D4, $8d96
008DA6: 303B42B8                 move.w  (-$48,PC,D4.w*2), D0
008DAA: B02D033C                 cmp.b   ($33c,A5), D0
008DAE: 671C                     beq     $8dcc
008DB0: 4A2D033C                 tst.b   ($33c,A5)
008DB4: 660A                     bne     $8dc0
008DB6: 3F3C0098                 move.w  #$98, -(A7)
008DBA: 4EB81886                 jsr     $1886.w
008DBE: 548F                     addq.l  #2, A7
008DC0: 1B40033C                 move.b  D0, ($33c,A5)
008DC4: 3F00                     move.w  D0, -(A7)
008DC6: 4EB81886                 jsr     $1886.w
008DCA: 548F                     addq.l  #2, A7
008DCC: 4E75                     rts
008DCE: 4A2D033C                 tst.b   ($33c,A5)
008DD2: 67F8                     beq     $8dcc
008DD4: 41FAFF88                 lea     (-$78,PC) ; ($8d5e), A0
008DD8: 7005                     moveq   #$5, D0
008DDA: 3F18                     move.w  (A0)+, -(A7)
008DDC: 4EB81A4E                 jsr     $1a4e.w
008DE0: 548F                     addq.l  #2, A7
008DE2: 51C8FFF6                 dbra    D0, $8dda
008DE6: 426D033B                 clr.w   ($33b,A5)
008DEA: 4E75                     rts

; ROM DATA 0x008d4a..0x008d5e exclusive: Two lists of five signed camera-axis thresholds.
; SHA256 c7d0a305a5ca92cb8b1ed1cb74a1074065793543771fba7070a425cd360a8398
008D4A: 0140010000C0008000400220020001E0 dc.w $0140, $0100, $00C0, $0080, $0040, $0220, $0200, $01E0
008D5A: 01C00180                         dc.w $01C0, $0180

; ROM DATA 0x008d5e..0x008d6a exclusive: Six original commandwords98..93 used by backwards selector and stop loop.
; SHA256 0f3253d1813e9c671d9abcf002cb44e7b0cfb044d4317c7d59765d62844eb693
008D5E: 00AA00AB00AC00AD00AE00AF         dc.w $00AA, $00AB, $00AC, $00AD, $00AE, $00AF

; Original32924 body/shadow image selection after projection
; C: logic/recovered_field_action.c :: powergoal_field_action_images
; Contract: reconstructed; source SHA256: 0a7a171f044874e4594e2aa2da29dbc3fc3c0290e075ed36a32528f8f00aeb55
; Program SHA256: 3e8f8cfb966374c0941b50931986ef3ab346eab99a86c07e055c1386a4e9ed2d
; Entries: 0x032924
; Original wrapping unsigned clip is(x+224)<448,(y+128)<384. Both body and shadow disappear when clipped. Visible rawscale<20000 selects lod+3 and doubles scale before4730; actor+54 retains unmodified projected scale. Actor+4c/+4e are written even when clipped; host owns those cache writes. FULL facingword>>5 indexes direction words32996, plus literal poseword+5a and selected six-base329a6 word. Full actor+20 body renderword is preserved; original tail177fa draws ground shadow3d5/word0. C is read-only and returns only these image/scale arguments.
; Validation: build/pwrgoal/field-action/validation.json [historical attestation only; original execution not repeated]
;

; Code interval begins at 0x032924
032924: 4CAA001C0006             movem.w ($6,A2), D2-D4
03292A: 4EB845FA                 jsr     $45fa.w
03292E: 3202                     move.w  D2, D1
032930: 064100E0                 addi.w  #$e0, D1
032934: 0C4101C0                 cmpi.w  #$1c0, D1
032938: 6454                     bcc     $3298e
03293A: 3203                     move.w  D3, D1
03293C: 06410080                 addi.w  #$80, D1
032940: 0C410180                 cmpi.w  #$180, D1
032944: 6448                     bcc     $3298e
032946: 25400054                 move.l  D0, ($54,A2)
03294A: 7A00                     moveq   #$0, D5
03294C: 0C8000020000             cmpi.l  #$20000, D0
032952: 6404                     bcc     $32958
032954: D080                     add.l   D0, D0
032956: 7A03                     moveq   #$3, D5
032958: 4EB84730                 jsr     $4730.w
03295C: 48AA000C004C             movem.w D2-D3, ($4c,A2)
032962: 302A0020                 move.w  ($20,A2), D0
032966: 4840                     swap    D0
032968: 302A005E                 move.w  ($5e,A2), D0
03296C: EA48                     lsr.w   #5, D0
03296E: 303B03200026             move.w  ($26,PC,D0.w*2), D0
032974: D06A005A                 add.w   ($5a,A2), D0
032978: DA6DFC48                 add.w   (-$3b8,A5), D5
03297C: D07B53200028             add.w   ($28,PC,D5.w*2), D0
032982: 4EB831A0                 jsr     $31a0.w
032986: 7A00                     moveq   #$0, D5
032988: 4EF9000177FA             jmp     $177fa.l
03298E: 48AA000C004C             movem.w D2-D3, ($4c,A2)
032994: 4E75                     rts

; ROM DATA 0x032996..0x0329a6 exclusive: Eight direction pose offsets0,3,3,6,9,12,15,15
; SHA256 387b7816cd5cdc00f7d35ab1e0e615834bd930eac7f49f6569bfd163160747aa
032996: 00000003000300060009000C000F000F dc.w $0000, $0003, $0003, $0006, $0009, $000C, $000F, $000F

; ROM DATA 0x0329a6..0x0329b2 exclusive: Six LOD/enlarged bases07d4,100c,100c,16c4,16c4,16c4
; SHA256 112675db0f58aa9a3986ab7042107bd12595b155f40f3b36ead36fd58376cfd0
0329A6: 07D4100C100C16C416C416C4         dc.w $07D4, $100C, $100C, $16C4, $16C4, $16C4

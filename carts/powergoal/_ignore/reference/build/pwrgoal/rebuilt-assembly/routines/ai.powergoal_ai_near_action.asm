; powergoal_ai_near_action
; C: logic/recovered_ai.c :: powergoal_ai_near_action
; Contract: reconstructed; source SHA256: ed61c1531d814c5ea8164fcd8156cb278dbbf128431a8151dd92a26fcd0d9f4b
; Program SHA256: 3e8f8cfb966374c0941b50931986ef3ab346eab99a86c07e055c1386a4e9ed2d
; Entries: 0x030336
; 
; Validation: build/pwrgoal/ai/validation.json [historical attestation only; original execution not repeated]
;

; Code interval begins at 0x030336
030336: 0C410400                 cmpi.w  #$400, D1
03033A: 6426                     bcc     $30362
03033C: 06000010                 addi.b  #$10, D0
030340: 024000E0                 andi.w  #$e0, D0
030344: 3400                     move.w  D0, D2
030346: E64A                     lsr.w   #3, D2
030348: E049                     lsr.w   #8, D1
03034A: D441                     add.w   D1, D2
03034C: 343B23200018             move.w  ($18,PC,D2.w*2), D2
030352: 6B0E                     bmi     $30362
030354: 3540005C                 move.w  D0, ($5c,A2)
030358: 4EBB2521004C             jsr     ([$4c,PC,D2.w*4])
03035E: 7000                     moveq   #$0, D0
030360: 4E75                     rts
030362: 70FF                     moveq   #-$1, D0
030364: 4E75                     rts

; ROM DATA 0x030366..0x0303a6 exclusive: Eight directions by four distance buckets
; SHA256 cb20a734c7e17a911eeeaa39685fc3f6a9e55cbc3e90f5aa07e1423e89983e50
030366: 00000001000200020001000100020002 dc.b $00, $00, $00, $01, $00, $02, $00, $02, $00, $01, $00, $01, $00, $02, $00, $02
030376: 0003FFFFFFFFFFFF0001000100020002 dc.b $00, $03, $FF, $FF, $FF, $FF, $FF, $FF, $00, $01, $00, $01, $00, $02, $00, $02
030386: 00000001000200020001000100020002 dc.b $00, $00, $00, $01, $00, $02, $00, $02, $00, $01, $00, $01, $00, $02, $00, $02
030396: 0004FFFFFFFFFFFF0001000100020002 dc.b $00, $04, $FF, $FF, $FF, $FF, $FF, $FF, $00, $01, $00, $01, $00, $02, $00, $02

; ROM DATA 0x0303a6..0x0303ba exclusive: Five original action pointers
; SHA256 2456c4f2114f88f38f2da48e9b8bf88470d0bca32802848c74502a8b94cccbd1
0303A6: 000161420001606A000163FE00016326 dc.b $00, $01, $61, $42, $00, $01, $60, $6A, $00, $01, $63, $FE, $00, $01, $63, $26
0303B6: 0001632C                         dc.b $00, $01, $63, $2C

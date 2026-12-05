; powergoal_ai_contact_offset
; C: logic/recovered_ai_animation.c :: powergoal_ai_contact_offset
; Contract: reconstructed; source SHA256: a1554152a410b26ce19c1346db51c90b2e4ab84536d5c8012fd18c1098560ef3
; Program SHA256: 3e8f8cfb966374c0941b50931986ef3ab346eab99a86c07e055c1386a4e9ed2d
; Entries: 0x00dad4
; 
; Validation: build/pwrgoal/ai-animations/original-instruction-validation.json [historical attestation only; original execution not repeated]
;

; Code interval begins at 0x00dad4
00DAD4: 302DFC48                 move.w  (-$3b8,A5), D0
00DAD8: 227B04EE                 movea.l (-$12,PC,D0.w*4), A1
00DADC: 302A005E                 move.w  ($5e,A2), D0
00DAE0: 06000010                 addi.b  #$10, D0
00DAE4: E648                     lsr.w   #3, D0
00DAE6: 0240001C                 andi.w  #$1c, D0
00DAEA: 22710000                 movea.l (A1,D0.w), A1
00DAEE: 302A0058                 move.w  ($58,A2), D0
00DAF2: 020000F8                 andi.b  #$f8, D0
00DAF6: E448                     lsr.w   #2, D0
00DAF8: D2C0                     adda.w  D0, A1
00DAFA: 1019                     move.b  (A1)+, D0
00DAFC: 4880                     ext.w   D0
00DAFE: 7200                     moveq   #$0, D1
00DB00: 1204                     move.b  D4, D1
00DB02: 6704                     beq     $db08
00DB04: C1C1                     muls.w  D1, D0
00DB06: E040                     asr.w   #8, D0
00DB08: D440                     add.w   D0, D2
00DB0A: 1019                     move.b  (A1)+, D0
00DB0C: 4880                     ext.w   D0
00DB0E: 3204                     move.w  D4, D1
00DB10: E049                     lsr.w   #8, D1
00DB12: 6704                     beq     $db18
00DB14: C1C1                     muls.w  D1, D0
00DB16: E040                     asr.w   #8, D0
00DB18: D640                     add.w   D0, D3
00DB1A: 4E75                     rts

; ROM DATA 0x00dac8..0x00dad4 exclusive: LOD pointers
; SHA256 59ad1aa80f0724ac815a2f4b982dfe6abeb743f6940fa9d0b5ab121f16b9e50e
00DAC8: 0000DB1C0000DBDC0000DC9C         dc.l $0000DB1C, $0000DBDC, $0000DC9C

; ROM DATA 0x00db1c..0x00db3c exclusive: LOD0: eight direction pointers
; SHA256 167e9fe03e3b8c989a85dc4c54d395ab1ec0385b54e78b81255d087db99ff599
00DB1C: 0000DB3C0000DB500000DB640000DB78 dc.l $0000DB3C, $0000DB50, $0000DB64, $0000DB78
00DB2C: 0000DB8C0000DBA00000DBB40000DBC8 dc.l $0000DB8C, $0000DBA0, $0000DBB4, $0000DBC8

; ROM DATA 0x00db3c..0x00dbdc exclusive: LOD0: eight sets of ten signed X/Y byte pairs
; SHA256 5c5c8d4759e2ee9216e97513f19ca96c63895297f0bf8582d417759b904bb1c2
00DB3C: 02000300040003000200020003000400 dc.b $02, $00, $03, $00, $04, $00, $03, $00, $02, $00, $02, $00, $03, $00, $04, $00
00DB4C: 03000200000000000000010100000000 dc.b $03, $00, $02, $00, $00, $00, $00, $00, $00, $00, $01, $01, $00, $00, $00, $00
00DB5C: 01010101010100000000000100020001 dc.b $01, $01, $01, $01, $01, $01, $00, $00, $00, $00, $00, $01, $00, $02, $00, $01
00DB6C: 00000000000100020001000000000000 dc.b $00, $00, $00, $00, $00, $01, $00, $02, $00, $01, $00, $00, $00, $00, $00, $00
00DB7C: 0000FF0100000000FF01FF01FF010000 dc.b $00, $00, $FF, $01, $00, $00, $00, $00, $FF, $01, $FF, $01, $FF, $01, $00, $00
00DB8C: FE00FD00FC00FD00FE00FE00FD00FC00 dc.b $FE, $00, $FD, $00, $FC, $00, $FD, $00, $FE, $00, $FE, $00, $FD, $00, $FC, $00
00DB9C: FD00FE00FF00FEFFFEFFFF000001FF00 dc.b $FD, $00, $FE, $00, $FF, $00, $FE, $FF, $FE, $FF, $FF, $00, $00, $01, $FF, $00
00DBAC: FEFFFEFFFF000001000000FF00FF0000 dc.b $FE, $FF, $FE, $FF, $FF, $00, $00, $01, $00, $00, $00, $FF, $00, $FF, $00, $00
00DBBC: 0001000000FF00FF00000001010002FF dc.b $00, $01, $00, $00, $00, $FF, $00, $FF, $00, $00, $00, $01, $01, $00, $02, $FF
00DBCC: 02FF01000001010002FF02FF01000001 dc.b $02, $FF, $01, $00, $00, $01, $01, $00, $02, $FF, $02, $FF, $01, $00, $00, $01

; ROM DATA 0x00dbdc..0x00dbfc exclusive: LOD1: eight direction pointers
; SHA256 47d27abacebb9cc8d60457151f603cdd68e56e8954f60bec6d36bb381a29be27
00DBDC: 0000DBFC0000DC100000DC240000DC38 dc.l $0000DBFC, $0000DC10, $0000DC24, $0000DC38
00DBEC: 0000DC4C0000DC600000DC740000DC88 dc.l $0000DC4C, $0000DC60, $0000DC74, $0000DC88

; ROM DATA 0x00dbfc..0x00dc9c exclusive: LOD1: eight sets of ten signed X/Y byte pairs
; SHA256 1d9a93bab40a65ae2713a5e285a40ed76cf48f47c08c83fe24361eb18346d769
00DBFC: 01000100020002000100010002000300 dc.b $01, $00, $01, $00, $02, $00, $02, $00, $01, $00, $01, $00, $02, $00, $03, $00
00DC0C: 02000100000001020101010000FF0000 dc.b $02, $00, $01, $00, $00, $00, $01, $02, $01, $01, $01, $00, $00, $FF, $00, $00
00DC1C: 00010202010000000000000100020001 dc.b $00, $01, $02, $02, $01, $00, $00, $00, $00, $00, $00, $01, $00, $02, $00, $01
00DC2C: 0000000100020003000100000000FF02 dc.b $00, $00, $00, $01, $00, $02, $00, $03, $00, $01, $00, $00, $00, $00, $FF, $02
00DC3C: FF01FF0000FF00000001FE02FF000000 dc.b $FF, $01, $FF, $00, $00, $FF, $00, $00, $00, $01, $FE, $02, $FF, $00, $00, $00
00DC4C: FF00FF00FE00FE00FF00FF00FE00FD00 dc.b $FF, $00, $FF, $00, $FE, $00, $FE, $00, $FF, $00, $FF, $00, $FE, $00, $FD, $00
00DC5C: FE00FF00010001010102010102000301 dc.b $FE, $00, $FF, $00, $01, $00, $01, $01, $01, $02, $01, $01, $02, $00, $03, $01
00DC6C: 02020103000101010000FF02FF04FF02 dc.b $02, $02, $01, $03, $00, $01, $01, $01, $00, $00, $FF, $02, $FF, $04, $FF, $02
00DC7C: FF02FF020002000400020000FF00FF01 dc.b $FF, $02, $FF, $02, $00, $02, $00, $04, $00, $02, $00, $00, $FF, $00, $FF, $01
00DC8C: FF02FF01FE00FD01FE02FF030001FF01 dc.b $FF, $02, $FF, $01, $FE, $00, $FD, $01, $FE, $02, $FF, $03, $00, $01, $FF, $01

; ROM DATA 0x00dc9c..0x00dcbc exclusive: LOD2: eight direction pointers
; SHA256 642a5275960f3939e798e90ebb6cc68b8889db3b308b88ef957c06116ac9903d
00DC9C: 0000DCBC0000DCD00000DCE40000DCF8 dc.l $0000DCBC, $0000DCD0, $0000DCE4, $0000DCF8
00DCAC: 0000DD0C0000DD200000DD340000DD48 dc.l $0000DD0C, $0000DD20, $0000DD34, $0000DD48

; ROM DATA 0x00dcbc..0x00dd5c exclusive: LOD2: eight sets of ten signed X/Y byte pairs
; SHA256 6d38e84146997999ae4161f0b91f9e470b0f2f0f252cd533ec0271113a988960
00DCBC: 01FF0101020003FF02FD01FD02010301 dc.b $01, $FF, $01, $01, $02, $00, $03, $FF, $02, $FD, $01, $FD, $02, $01, $03, $01
00DCCC: 02FEFFFCFAFFFC01FC02FD02FBFFFAFF dc.b $02, $FE, $FF, $FC, $FA, $FF, $FC, $01, $FC, $02, $FD, $02, $FB, $FF, $FA, $FF
00DCDC: FA01FB02FC02FCFF01FF0101000000FF dc.b $FA, $01, $FB, $02, $FC, $02, $FC, $FF, $01, $FF, $01, $01, $00, $00, $00, $FF
00DCEC: 00FE00FFFF02FF0100FF01FF08FF0601 dc.b $00, $FE, $00, $FF, $FF, $02, $FF, $01, $00, $FF, $01, $FF, $08, $FF, $06, $01
00DCFC: 0602050207FF08FF08010702060206FF dc.b $06, $02, $05, $02, $07, $FF, $08, $FF, $08, $01, $07, $02, $06, $02, $06, $FF
00DD0C: 01FF01010000FFFF00FD01FD0001FF01 dc.b $01, $FF, $01, $01, $00, $00, $FF, $FF, $00, $FD, $01, $FD, $00, $01, $FF, $01
00DD1C: 00FE03FC03FF0303020302FF03FC04FE dc.b $00, $FE, $03, $FC, $03, $FF, $03, $03, $02, $03, $02, $FF, $03, $FC, $04, $FE
00DD2C: 04020301030003FDFF00FE02FE03FE00 dc.b $04, $02, $03, $01, $03, $00, $03, $FD, $FF, $00, $FE, $02, $FE, $03, $FE, $00
00DD3C: FFFEFF000002000300020000FFFFFF03 dc.b $FF, $FE, $FF, $00, $00, $02, $00, $03, $00, $02, $00, $00, $FF, $FF, $FF, $03
00DD4C: 000300FFFFFCFEFEFE02FF01FF00FFFD dc.b $00, $03, $00, $FF, $FF, $FC, $FE, $FE, $FE, $02, $FF, $01, $FF, $00, $FF, $FD

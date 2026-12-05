; Official airborne/ground/getup pose selection fromliveD5 andA3
; C: logic/recovered_official_contact.c :: draw_sequence
; Contract: factored-helper; source SHA256: 48e1ee04f3464f4f2d4c4e57d0e41995a32a751c6a8a9dc7e760694dbab66d12
; Program SHA256: 3e8f8cfb966374c0941b50931986ef3ab346eab99a86c07e055c1386a4e9ed2d
; Entries: 0x0071cc, 0x00735c
; 717a bases serve airborne/ground,7186 bases servegetup. Index=(LOD*2+D5.high).w signed; image=base+ROMword[A3]+D5.low modulo65536. Original71cc hasclip beforeselection; candidate emittedbeforeclip andproject helper applies visiblecache. Native render transport retains table,base,pose,height,layer andeventindex. Explicit projectionboundary means candidate is not an asserted visible queue call.
; Validation: build/pwrgoal/official-contact/validation.json [historical attestation only; original execution not repeated]
;

; Code interval begins at 0x0071cc
0071CC: 4EBA0A3A                 jsr     ($a3a,PC) ; ($7c08)
0071D0: 7000                     moveq   #$0, D0
0071D2: 302DFC48                 move.w  (-$3b8,A5), D0
0071D6: D040                     add.w   D0, D0
0071D8: 2205                     move.l  D5, D1
0071DA: 4841                     swap    D1
0071DC: D041                     add.w   D1, D0
0071DE: 303B009A                 move.w  (-$66,PC,D0.w), D0
0071E2: D053                     add.w   (A3), D0
0071E4: D045                     add.w   D5, D0
0071E6: 4EFA09EE                 jmp     ($9ee,PC) ; ($7bd6)

; Code interval begins at 0x00735c
00735C: 7000                     moveq   #$0, D0
00735E: 302DFC48                 move.w  (-$3b8,A5), D0
007362: D040                     add.w   D0, D0
007364: 2205                     move.l  D5, D1
007366: 4841                     swap    D1
007368: D041                     add.w   D1, D0
00736A: 303B0120FE1A             move.w  (-$1e6,PC,D0.w), D0
007370: D053                     add.w   (A3), D0
007372: D045                     add.w   D5, D0
007374: 4EBA0860                 jsr     ($860,PC) ; ($7bd6)

; ROM DATA 0x00717a..0x007186 exclusive: Airborne/groundbases2425,256d,256d,24b5,261f,261f
; SHA256 191c62cb2f4a1756d16ba1905eb2fca0a3037b0e56d53b6a94e70786606562a7
00717A: 2425256D256D24B5261F261F         dc.w $2425, $256D, $256D, $24B5, $261F, $261F

; ROM DATA 0x007186..0x007192 exclusive: Getupbases240d,2555,2555,249d,2607,2607
; SHA256 7990883876598d28b3d943abd6d5b0c2f3d18020ad3a8f94ff29cd631b04f94e
007186: 240D25552555249D26072607         dc.w $240D, $2555, $2555, $249D, $2607, $2607

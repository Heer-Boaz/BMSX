; powergoal_player_tick_to_dispatch
; C: logic/recovered_player.c :: powergoal_player_tick_to_dispatch
; Contract: reconstructed; source SHA256: 3ad8d4fd31e1d7c9c836ffaf38e352a172d82acaac8829f13c055830bc10f740
; Program SHA256: 3e8f8cfb966374c0941b50931986ef3ab346eab99a86c07e055c1386a4e9ed2d
; Entries: 0x01540c, 0x01734e
; 
; Validation: build/pwrgoal/ai-actions/validation.json [historical attestation only; original execution not repeated]
;

; Code interval begins at 0x01540c
01540C: 544F                     addq.w  #2, A7
01540E: 4CAA000C0006             movem.w ($6,A2), D2-D3
015414: 51CEFF46                 dbra    D6, $1535c
015418: 5047                     addq.w  #8, D7
01541A: 526A0058                 addq.w  #1, ($58,A2)
01541E: 082A00020059             btst    #$2, ($59,A2)
015424: 6606                     bne     $1542c
015426: 7C02                     moveq   #$2, D6
015428: 6000FF32                 bra     $1535c
01542C: 042A00780099             subi.b  #$78, ($99,A2)
015432: 156A0099005F             move.b  ($99,A2), ($5f,A2)
015438: 426A0098                 clr.w   ($98,A2)
01543C: 426A009E                 clr.w   ($9e,A2)
015440: 4E75                     rts

; Code interval begins at 0x015a48
015A48: 08920005                 bclr    #$5, (A2)
015A4C: 426A0092                 clr.w   ($92,A2)
015A50: 6000F156                 bra     $14ba8

; Code interval begins at 0x01734e
01734E: 544F                     addq.w  #2, A7
017350: 4CAA000C0006             movem.w ($6,A2), D2-D3
017356: 51CEFFD6                 dbra    D6, $1732e
01735A: 506A00A4                 addq.w  #8, ($a4,A2)
01735E: 3C1C                     move.w  (A4)+, D6
017360: 6ACC                     bpl     $1732e
017362: 426A0088                 clr.w   ($88,A2)
017366: 4E75                     rts

; ROM DATA 0x015b02..0x015b10 exclusive: Ground follow-through counters
; SHA256 2cec9272bd4d4d4ce6176af0b5e190a84b362114fbf77eb015a9c35c371a3756
015B02: 000200060004000400040004FFFF     dc.b $00, $02, $00, $06, $00, $04, $00, $04, $00, $04, $00, $04, $FF, $FF

; Replaymarkeringen inspecteren
; C: logic/recovered_match.c :: powergoal_match_inspect_replay
; Contract: partial; source SHA256: 2aedd8bd433889602df64d29d6e57cdbbd9456d11602c09dee7327cfdf12b3e6
; Program SHA256: 3e8f8cfb966374c0941b50931986ef3ab346eab99a86c07e055c1386a4e9ed2d
; Entries: 0x014604, 0x014690
; Het replayafspelen blijft extern; alleen inspectie, markerwijzigingen en de wait-keuze zijn vertaald.
; Validation: build/pwrgoal/match/validation.json [historical attestation only; original execution not repeated]
;

; Code interval begins at 0x014604
014604: 4A2D011D                 tst.b   ($11d,A5)
014608: 6A000086                 bpl     $14690
01460C: 206D1B8A                 movea.l ($1b8a,A5), A0
014610: 4A30016200660016         tst.b   ([$66,A0],$16)
014618: 67000076                 beq     $14690
01461C: 41F900418000             lea     $418000.l, A0
014622: 242D0832                 move.l  ($832,A5), D2
014626: 42B02800                 clr.l   (A0,D2.l)
01462A: 7000                     moveq   #$0, D0
01462C: 363C0257                 move.w  #$257, D3
014630: 78FF                     moveq   #-$1, D4
014632: 5142                     subq.w  #8, D2
014634: E8F0001A2800             bftst   (A0,D2.l) {0:26}; (2+)
01463A: 6EF6                     bgt     $14632
01463C: 6720                     beq     $1465e
01463E: 32302802                 move.w  ($2,A0,D2.l), D1
014642: 6712                     beq     $14656
014644: 6B4A                     bmi     $14690
014646: 0C010011                 cmpi.b  #$11, D1
01464A: 660A                     bne     $14656
01464C: 4A04                     tst.b   D4
01464E: 6706                     beq     $14656
014650: 50F02802                 st      ($2,A0,D2.l)
014654: 7800                     moveq   #$0, D4
014656: D041                     add.w   D1, D0
014658: 5142                     subq.w  #8, D2
01465A: 51CBFFD6                 dbra    D3, $14632
01465E: 0C400050                 cmpi.w  #$50, D0
014662: 652C                     bcs     $14690

; Code interval begins at 0x014690
014690: 50ED083B                 st      ($83b,A5)
014694: 51ED0841                 sf      ($841,A5)
014698: 4E75                     rts

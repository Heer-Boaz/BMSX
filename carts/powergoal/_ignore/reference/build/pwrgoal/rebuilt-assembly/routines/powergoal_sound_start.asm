; Sound-ID starten met alle guards
; C: logic/recovered_sound_commands.c :: powergoal_sound_start
; Contract: reconstructed; source SHA256: 4fdbda85bf9a8dd56bc2fb2860ee4111e8db314641b87179542386d1d93358e9
; Program SHA256: 3e8f8cfb966374c0941b50931986ef3ab346eab99a86c07e055c1386a4e9ed2d
; Entries: 0x001886
; Main-CPU commandlogica. Audio-CPU interpreter, synthesizer en uiteindelijke mix zijn afzonderlijke onderdelen.
; Validation: build/pwrgoal/sound-commands/validation.json [historical attestation only; original execution not repeated]
;

; Code interval begins at 0x001886
001886: 4A2D8110                 tst.b   (-$7ef0,A5)
00188A: 660E                     bne     $189a
00188C: 4A2D011D                 tst.b   ($11d,A5)
001890: 6B0A                     bmi     $189c
001892: 082D0006F7AA             btst    #$6, (-$856,A5)
001898: 6602                     bne     $189c
00189A: 4E75                     rts

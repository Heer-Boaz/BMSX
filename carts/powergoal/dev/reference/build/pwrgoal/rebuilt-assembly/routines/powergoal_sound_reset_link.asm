; Soundlink resetten
; C: logic/recovered_sound_commands.c :: powergoal_sound_reset_link
; Contract: reconstructed; source SHA256: 4fdbda85bf9a8dd56bc2fb2860ee4111e8db314641b87179542386d1d93358e9
; Program SHA256: 3e8f8cfb966374c0941b50931986ef3ab346eab99a86c07e055c1386a4e9ed2d
; Entries: 0x0017b0
; Main-CPU commandlogica. Audio-CPU interpreter, synthesizer en uiteindelijke mix zijn afzonderlijke onderdelen.
; Validation: build/pwrgoal/sound-commands/validation.json [historical attestation only; original execution not repeated]
;

; Code interval begins at 0x0017b0
0017B0: 48E7FFFE                 movem.l D0-D7/A0-A6, -(A7)
0017B4: 41F900C00000             lea     $c00000.l, A0
0017BA: 303C01FF                 move.w  #$1ff, D0
0017BE: 7200                     moveq   #$0, D1
0017C0: 20C1                     move.l  D1, (A0)+
0017C2: 51C8FFFC                 dbra    D0, $17c0
0017C6: 2B7C000EBF16E7C8         move.l  #$ebf16, (-$1838,A5)
0017CE: 422DE7CC                 clr.b   (-$1834,A5)
0017D2: 4CDF7FFF                 movem.l (A7)+, D0-D7/A0-A6
0017D6: 4E75                     rts

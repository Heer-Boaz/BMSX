; Gevolgde sequence/noot stoppen
; C: logic/recovered_sound_commands.c :: powergoal_sound_stop
; Contract: reconstructed; source SHA256: 4fdbda85bf9a8dd56bc2fb2860ee4111e8db314641b87179542386d1d93358e9
; Program SHA256: 3e8f8cfb966374c0941b50931986ef3ab346eab99a86c07e055c1386a4e9ed2d
; Entries: 0x001a4e
; Main-CPU commandlogica. Audio-CPU interpreter, synthesizer en uiteindelijke mix zijn afzonderlijke onderdelen.
; Validation: build/pwrgoal/sound-commands/validation.json [historical attestation only; original execution not repeated]
;

; Code interval begins at 0x001a4e
001A4E: 48E7E0F0                 movem.l D0-D2/A0-A3, -(A7)
001A52: 302F0020                 move.w  ($20,A7), D0
001A56: 43F900C00000             lea     $c00000.l, A1
001A5C: 32290480                 move.w  ($480,A1), D1
001A60: E249                     lsr.w   #1, D1
001A62: 206DE7C8                 movea.l (-$1838,A5), A0
001A66: 20700400                 movea.l (A0,D0.w*4), A0
001A6A: 7000                     moveq   #$0, D0
001A6C: 1018                     move.b  (A0)+, D0
001A6E: 303B0216                 move.w  ($16,PC,D0.w*2), D0
001A72: 4E71                     nop
001A74: 4E71                     nop
001A76: 4EBB000E                 jsr     ($e,PC,D0.w)
001A7A: D241                     add.w   D1, D1
001A7C: 33410480                 move.w  D1, ($480,A1)
001A80: 4CDF0F07                 movem.l (A7)+, D0-D2/A0-A3
001A84: 4E75                     rts

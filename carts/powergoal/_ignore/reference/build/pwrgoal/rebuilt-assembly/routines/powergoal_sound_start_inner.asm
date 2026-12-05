; Sounddispatch na eerste guards
; C: logic/recovered_sound_commands.c :: powergoal_sound_start_inner
; Contract: reconstructed; source SHA256: 4fdbda85bf9a8dd56bc2fb2860ee4111e8db314641b87179542386d1d93358e9
; Program SHA256: 3e8f8cfb966374c0941b50931986ef3ab346eab99a86c07e055c1386a4e9ed2d
; Entries: 0x00189c
; Main-CPU commandlogica. Audio-CPU interpreter, synthesizer en uiteindelijke mix zijn afzonderlijke onderdelen.
; Validation: build/pwrgoal/sound-commands/validation.json [historical attestation only; original execution not repeated]
;

; Code interval begins at 0x00189c
00189C: 4A2DE7CC                 tst.b   (-$1834,A5)
0018A0: 66F8                     bne     $189a
0018A2: 48E7E0E0                 movem.l D0-D2/A0-A2, -(A7)
0018A6: 302F001C                 move.w  ($1c,A7), D0
0018AA: 6B34                     bmi     $18e0
0018AC: 3439000EC25A             move.w  $ec25a.l, D2
0018B2: B042                     cmp.w   D2, D0
0018B4: 6E2A                     bgt     $18e0
0018B6: 43F900C00000             lea     $c00000.l, A1
0018BC: 32290480                 move.w  ($480,A1), D1
0018C0: E249                     lsr.w   #1, D1
0018C2: 206DE7C8                 movea.l (-$1838,A5), A0
0018C6: 20700400                 movea.l (A0,D0.w*4), A0
0018CA: 7000                     moveq   #$0, D0
0018CC: 1018                     move.b  (A0)+, D0
0018CE: 303B0216                 move.w  ($16,PC,D0.w*2), D0
0018D2: 4E71                     nop
0018D4: 4E71                     nop
0018D6: 4EBB000E                 jsr     ($e,PC,D0.w)
0018DA: D241                     add.w   D1, D1
0018DC: 33410480                 move.w  D1, ($480,A1)
0018E0: 4CDF0707                 movem.l (A7)+, D0-D2/A0-A2
0018E4: 4E75                     rts

; Lengtepacket naar gedeelde ringbuffer schrijven
; C: logic/recovered_sound_commands.c :: emit_scratch
; Contract: reconstructed; source SHA256: 4fdbda85bf9a8dd56bc2fb2860ee4111e8db314641b87179542386d1d93358e9
; Program SHA256: 3e8f8cfb966374c0941b50931986ef3ab346eab99a86c07e055c1386a4e9ed2d
; Entries: 0x0017d8
; Interne helper; elk bufferindexincrement wrapt op1024bytes.
; Validation: build/pwrgoal/sound-commands/validation.json [historical attestation only; original execution not repeated]
;

; Code interval begins at 0x0017d8
0017D8: 45EDE850                 lea     (-$17b0,A5), A2
0017DC: 7000                     moveq   #$0, D0
0017DE: 101A                     move.b  (A2)+, D0
0017E0: 13801000                 move.b  D0, (A1,D1.w)
0017E4: 5340                     subq.w  #1, D0
0017E6: 6004                     bra     $17ec
0017E8: 139A1000                 move.b  (A2)+, (A1,D1.w)
0017EC: 5241                     addq.w  #1, D1
0017EE: 024103FF                 andi.w  #$3ff, D1
0017F2: 51C8FFF4                 dbra    D0, $17e8
0017F6: 4E75                     rts

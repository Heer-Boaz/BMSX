; Exacte inhaalversnelling en bytebrede stopafstand
; C: logic/recovered_camera.c :: follow_acceleration
; Contract: internal-helper; source SHA256: 6e240d48d6e8876d0d73c282c1d92269d578e1fe1bd00950700f60ebff817137
; Program SHA256: 3e8f8cfb966374c0941b50931986ef3ab346eab99a86c07e055c1386a4e9ed2d
; Entries: 0x006e10
; ADDQ.B does not carry into high byte; signedSUBQ/BLE/BGT includes overflow boundary cases. InputsD0.w distance,A0speed,A1mode,A5 globals.
; Validation: build/pwrgoal/camera/validation.json [historical attestation only; original execution not repeated]
;

; Code interval begins at 0x006e10
006E10: 4A11                     tst.b   (A1)
006E12: 6A2C                     bpl     $6e40
006E14: 5450                     addq.w  #2, (A0)
006E16: 3E2D013C                 move.w  ($13c,A5), D7
006E1A: BE50                     cmp.w   (A0), D7
006E1C: 6C02                     bge     $6e20
006E1E: 3087                     move.w  D7, (A0)
006E20: 3810                     move.w  (A0), D4
006E22: 48C4                     ext.l   D4
006E24: 5244                     addq.w  #1, D4
006E26: 3A04                     move.w  D4, D5
006E28: 5404                     addq.b  #2, D4
006E2A: 7E00                     moveq   #$0, D7
006E2C: E44D                     lsr.w   #2, D5
006E2E: 6404                     bcc     $6e34
006E30: 7E02                     moveq   #$2, D7
006E32: DE45                     add.w   D5, D7
006E34: C8C5                     mulu.w  D5, D4
006E36: D847                     add.w   D7, D4
006E38: B044                     cmp.w   D4, D0
006E3A: 6E1A                     bgt     $6e56
006E3C: 4411                     neg.b   (A1)
006E3E: 6016                     bra     $6e56
006E40: 5540                     subq.w  #2, D0
006E42: 6F0A                     ble     $6e4e
006E44: 5550                     subq.w  #2, (A0)
006E46: 6E0E                     bgt     $6e56
006E48: 30BC0002                 move.w  #$2, (A0)
006E4C: 6008                     bra     $6e56
006E4E: 51D1                     sf      (A1)
006E50: 7000                     moveq   #$0, D0
006E52: 3080                     move.w  D0, (A0)
006E54: 4E75                     rts
006E56: 3010                     move.w  (A0), D0
006E58: 4E75                     rts

; Original corner release sound, straight/curve branch and launch tail
; C: logic/recovered_restart.c :: kick
; Contract: factored-helper; source SHA256: 20f2b00dc1cee3262e176377d277bfb941cc17c57a5e7d463bacbb63c4934093
; Program SHA256: 3e8f8cfb966374c0941b50931986ef3ab346eab99a86c07e055c1386a4e9ed2d
; Entries: 0x0109ee
; Human low-nibble direction and signed byte angle difference or AI RNG choose2b01e/2b004/2b00c. AI first tests the high byte of current RNG before optionally advancing1fbe. Actor highbytebit5 is set; signed distance>800 selects sound60, else52. Launch uses existing exact ball-launch C; curved tail enters2b022 without the separate68 sound producer.
; Validation: build/pwrgoal/restart/validation.json [historical attestation only; original execution not repeated]
;

; Code interval begins at 0x001fbe
001FBE: 302DE860                 move.w  (-$17a0,A5), D0
001FC2: 0A409630                 eori.w  #$9630, D0
001FC6: 04406553                 subi.w  #$6553, D0
001FCA: E558                     rol.w   #2, D0
001FCC: 3B40E860                 move.w  D0, (-$17a0,A5)
001FD0: 4E75                     rts

; Code interval begins at 0x0109ee
0109EE: 41F90002B01E             lea     $2b01e.l, A0
0109F4: 4A6A006E                 tst.w   ($6e,A2)
0109F8: 6A0C                     bpl     $10a06
0109FA: 4A2DE860                 tst.b   (-$17a0,A5)
0109FE: 6B3E                     bmi     $10a3e
010A00: 4EB81FBE                 jsr     $1fbe.w
010A04: 6028                     bra     $10a2e
010A06: 302A0028                 move.w  ($28,A2), D0
010A0A: 0240000F                 andi.w  #$f, D0
010A0E: 303B0320D34C             move.w  (-$2cb4,PC,D0.w*2), D0
010A14: 6B28                     bmi     $10a3e
010A16: 322D0788                 move.w  ($788,A5), D1
010A1A: 9001                     sub.b   D1, D0
010A1C: 6720                     beq     $10a3e
010A1E: 4880                     ext.w   D0
010A20: 3200                     move.w  D0, D1
010A22: 06410060                 addi.w  #$60, D1
010A26: 0C4100C1                 cmpi.w  #$c1, D1
010A2A: 6412                     bcc     $10a3e
010A2C: 4A00                     tst.b   D0
010A2E: 6A08                     bpl     $10a38
010A30: 41F90002B004             lea     $2b004.l, A0
010A36: 6006                     bra     $10a3e
010A38: 41F90002B00C             lea     $2b00c.l, A0
010A3E: 08D20005                 bset    #$5, (A2)
010A42: 4CAD00070788             movem.w ($788,A5), D0-D2
010A48: 0C410800                 cmpi.w  #$800, D1
010A4C: 6F0C                     ble     $10a5a
010A4E: 3F3C0060                 move.w  #$60, -(A7)
010A52: 4EB81886                 jsr     $1886.w
010A56: 548F                     addq.l  #2, A7
010A58: 600A                     bra     $10a64
010A5A: 3F3C0052                 move.w  #$52, -(A7)
010A5E: 4EB81886                 jsr     $1886.w
010A62: 548F                     addq.l  #2, A7
010A64: 4ED0                     jmp     (A0)

; ROM DATA 0x00dd5c..0x00dd7c exclusive: Original human direction-input words
; SHA256 02515b18ff1b15e6c7b3740b8b8d225048bacfedef454d97de1a9cfe44699f73
00DD5C: FFFFFFFFFFFFFFFFFFFF00A000600080 dc.w $FFFF, $FFFF, $FFFF, $FFFF, $FFFF, $00A0, $0060, $0080
00DD6C: FFFF00E000200000FFFF00C00040FFFF dc.w $FFFF, $00E0, $0020, $0000, $FFFF, $00C0, $0040, $FFFF

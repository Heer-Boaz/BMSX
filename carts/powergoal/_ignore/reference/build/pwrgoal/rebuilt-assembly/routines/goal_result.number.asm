; Original low-byte decimal number formatter
; C: logic/recovered_goal_result.c :: number
; Contract: factored-helper; source SHA256: fce5cb18a2e72a76c0db46b8cb35307f590df8a54b0d1b4c8abe55f8be0d2c70
; Program SHA256: 3e8f8cfb966374c0941b50931986ef3ab346eab99a86c07e055c1386a4e9ed2d
; Entries: 0x0434be
; Task-local D4.high is zero at these callers. D0.lowbyte is formatted into1..3 original digits; leading cells are omitted entirely. MOVEM restores callerD6 and other saved registers.
; Validation: build/pwrgoal/goal-result/validation.json [historical attestation only; original execution not repeated]
;

; Code interval begins at 0x0434be
0434BE: 48E70F00                 movem.l D4-D7, -(A7)
0434C2: 3800                     move.w  D0, D4
0434C4: 024400FF                 andi.w  #$ff, D4
0434C8: 7A00                     moveq   #$0, D5
0434CA: 7E64                     moveq   #$64, D7
0434CC: 611C                     bsr     $434ea
0434CE: 7E0A                     moveq   #$a, D7
0434D0: 6118                     bsr     $434ea
0434D2: 6106                     bsr     $434da
0434D4: 4CDF00F0                 movem.l (A7)+, D4-D7
0434D8: 4E75                     rts
0434DA: 1A3C0030                 move.b  #$30, D5
0434DE: 1C04                     move.b  D4, D6
0434E0: DC05                     add.b   D5, D6
0434E2: 3106                     move.w  D6, -(A0)
0434E4: 4844                     swap    D4
0434E6: 48C4                     ext.l   D4
0434E8: 4E75                     rts
0434EA: 88C7                     divu.w  D7, D4
0434EC: 66EC                     bne     $434da
0434EE: 1C05                     move.b  D5, D6
0434F0: 66F0                     bne     $434e2
0434F2: 60F0                     bra     $434e4

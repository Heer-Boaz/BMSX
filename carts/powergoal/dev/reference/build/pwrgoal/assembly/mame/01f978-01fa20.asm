01F978: 13FC 00FF 0041 033B move.b  #$ff, $41033b.l
01F980: 4EB9 0000 D44C      jsr     $d44c.l
01F986: 3F3C 001F           move.w  #$1f, -(A7)
01F98A: 4EB8 0A36           jsr     $a36.w
01F98E: 544F                addq.w  #2, A7
01F990: 3F3C 005B           move.w  #$5b, -(A7)
01F994: 4EB8 1886           jsr     $1886.w
01F998: 548F                addq.l  #2, A7
01F99A: 4EBA 00FC           jsr     ($fc,PC) ; ($1fa98)
01F99E: 6B18                bmi     $1f9b8
01F9A0: 422D 079C           clr.b   ($79c,A5)
01F9A4: 302A 005E           move.w  ($5e,A2), D0
01F9A8: 323C 1000           move.w  #$1000, D1
01F9AC: 343C 0030           move.w  #$30, D2
01F9B0: 4EB9 0002 B0F0      jsr     $2b0f0.l
01F9B6: 4E75                rts
01F9B8: 302A 005E           move.w  ($5e,A2), D0
01F9BC: 322E 002C           move.w  ($2c,A6), D1
01F9C0: 343C 0030           move.w  #$30, D2
01F9C4: 4EB9 0002 B0F0      jsr     $2b0f0.l
01F9CA: 4E75                rts
01F9CC: 13FC 00FF 0041 033B move.b  #$ff, $41033b.l
01F9D4: 4EB9 0000 D44C      jsr     $d44c.l
01F9DA: 3F3C 001F           move.w  #$1f, -(A7)
01F9DE: 4EB8 0A36           jsr     $a36.w
01F9E2: 544F                addq.w  #2, A7
01F9E4: 3F3C 007C           move.w  #$7c, -(A7)
01F9E8: 4EB8 1886           jsr     $1886.w
01F9EC: 548F                addq.l  #2, A7
01F9EE: 4EBA 00A8           jsr     ($a8,PC) ; ($1fa98)
01F9F2: 6B18                bmi     $1fa0c
01F9F4: 422D 079C           clr.b   ($79c,A5)
01F9F8: 302A 005E           move.w  ($5e,A2), D0
01F9FC: 323C 1800           move.w  #$1800, D1
01FA00: 343C 0040           move.w  #$40, D2
01FA04: 4EB9 0002 B01E      jsr     $2b01e.l
01FA0A: 4E75                rts
01FA0C: 302A 005E           move.w  ($5e,A2), D0
01FA10: 322E 002C           move.w  ($2c,A6), D1
01FA14: 343C 0030           move.w  #$30, D2
01FA18: 4EB9 0002 B01E      jsr     $2b01e.l
01FA1E: 4E75                rts

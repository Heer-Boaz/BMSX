; Oorspronkelijke duikhoogte en alternatieve grond-effecttak
; C: logic/recovered_keeper.c :: dive_height
; Contract: factored-helper; source SHA256: b9b299f47393b81cebb027d62a198fb2f8cb8850df856cbfa2a0b32834f878aa
; Program SHA256: 3e8f8cfb966374c0941b50931986ef3ab346eab99a86c07e055c1386a4e9ed2d
; Entries: 0x01cce6, 0x01cf1a
; Beide originele callers delen hetzelfde gedrag: contextbyte36==0 leest een woord op22820+signed(context+12)*2; anders actorhoogte0 en op seedbit0 een effect0-request. De normale hoogtegegevens bevatten30 woorden. Bij teller30 leest het origineel daadwerkelijk het aangrenzende opcodewoord1b40 op2285c (MOVE.B D0,875(A5)); dit is geen31e bedoeld tabelwoord. Dezelfde onbegrensde ROM-read is in C behouden en in capture003/interval31 waargenomen. Het aangrenzende opcodewoord staat apart in adjacent_opcode_read, zodat de kaart code niet als normale tabeldata classificeert.
; Validation: build/pwrgoal/keeper-reaction/validation.json [historical attestation only; original execution not repeated]
;

; Code interval begins at 0x01cce6
01CCE6: 4A2E0036                 tst.b   ($36,A6)
01CCEA: 671C                     beq     $1cd08
01CCEC: 426A000A                 clr.w   ($a,A2)
01CCF0: 082D00008115             btst    #$0, (-$7eeb,A5)
01CCF6: 670E                     beq     $1cd06
01CCF8: 303C0000                 move.w  #$0, D0
01CCFC: 4CAA001C0006             movem.w ($6,A2), D2-D4
01CD02: 4EB852BE                 jsr     $52be.w
01CD06: 6012                     bra     $1cd1a
01CD08: 41FA5B0C                 lea     ($5b0c,PC) ; ($22816), A0
01CD0C: 41E8000A                 lea     ($a,A0), A0
01CD10: 302E0012                 move.w  ($12,A6), D0
01CD14: 35700200000A             move.w  (A0,D0.w*2), ($a,A2)

; Code interval begins at 0x01cf1a
01CF1A: 4A2E0036                 tst.b   ($36,A6)
01CF1E: 671C                     beq     $1cf3c
01CF20: 426A000A                 clr.w   ($a,A2)
01CF24: 082D00008115             btst    #$0, (-$7eeb,A5)
01CF2A: 670E                     beq     $1cf3a
01CF2C: 303C0000                 move.w  #$0, D0
01CF30: 4CAA001C0006             movem.w ($6,A2), D2-D4
01CF36: 4EB852BE                 jsr     $52be.w
01CF3A: 6012                     bra     $1cf4e
01CF3C: 41FA58D8                 lea     ($58d8,PC) ; ($22816), A0
01CF40: 41E8000A                 lea     ($a,A0), A0
01CF44: 302E0012                 move.w  ($12,A6), D0
01CF48: 35700200000A             move.w  (A0,D0.w*2), ($a,A2)

; ROM DATA 0x022820..0x02285c exclusive: Dertig oorspronkelijke duikhoogtewoorden; teller30 leest aangrenzende code, afzonderlijk verklaard
; SHA256 43b2650a4e97836414ad7dab066dbdc3dd92a4b3a4fa0d5a2e84e46745bbc7be
022820: 001E003B0056006E0084009900AB00BB dc.w $001E, $003B, $0056, $006E, $0084, $0099, $00AB, $00BB
022830: 00C800D400DE00E500EA00EE00EF00EF dc.w $00C8, $00D4, $00DE, $00E5, $00EA, $00EE, $00EF, $00EF
022840: 00EE00EA00EA00DE00D400C800BB00AB dc.w $00EE, $00EA, $00EA, $00DE, $00D4, $00C8, $00BB, $00AB
022850: 00990084006E0056003B001E         dc.w $0099, $0084, $006E, $0056, $003B, $001E

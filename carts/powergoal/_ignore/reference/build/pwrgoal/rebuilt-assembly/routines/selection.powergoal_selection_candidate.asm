; powergoal_selection_candidate
; C: logic/recovered_selection.c :: powergoal_selection_candidate
; Contract: reconstructed; source SHA256: 9de0cae972e2fd60a7d7e327db1c43b9a6f93049471d62739d237eb50e51d294
; Program SHA256: 3e8f8cfb966374c0941b50931986ef3ab346eab99a86c07e055c1386a4e9ed2d
; Entries: 0x02c204
; Standalone original helper returns Z/zero D0.b on no candidate; otherwise D0=-1 and A3=actor. C returns zero or that actor pointer. Memory-indirect indexed operands at2c20c/2c27a require correct MC68020 disassembly.
; Validation: build/pwrgoal/selection/validation.json [historical attestation only; original execution not repeated]
;

; Code interval begins at 0x02c204
02C204: 7000                     moveq   #$0, D0
02C206: 7203                     moveq   #$3, D1
02C208: 47EA002C                 lea     ($2c,A2), A3
02C20C: 4CB3000C01520006         movem.w ([A3],$6), D2-D3
02C214: 946D3B4E                 sub.w   ($3b4e,A5), D2
02C218: 966D3B50                 sub.w   ($3b50,A5), D3
02C21C: 4A2A0017                 tst.b   ($17,A2)
02C220: 6706                     beq     $2c228
02C222: 06420040                 addi.w  #$40, D2
02C226: 6004                     bra     $2c22c
02C228: 04420040                 subi.w  #$40, D2
02C22C: 0C42FBA0                 cmpi.w  #-$460, D2
02C230: 6D14                     blt     $2c246
02C232: 0C420460                 cmpi.w  #$460, D2
02C236: 6E0E                     bgt     $2c246
02C238: 0C43FD60                 cmpi.w  #-$2a0, D3
02C23C: 6D08                     blt     $2c246
02C23E: 0C4304A0                 cmpi.w  #$4a0, D3
02C242: 6E02                     bgt     $2c246
02C244: 03C0                     bset    D1, D0
02C246: 588B                     addq.l  #4, A3
02C248: 51C9FFC2                 dbra    D1, $2c20c
02C24C: 4A00                     tst.b   D0
02C24E: 6602                     bne     $2c252
02C250: 4E75                     rts
02C252: 7203                     moveq   #$3, D1
02C254: 47EA002C                 lea     ($2c,A2), A3
02C258: 0300                     btst    D1, D0
02C25A: 660A                     bne     $2c266
02C25C: 588B                     addq.l  #4, A3
02C25E: 51C9FFF8                 dbra    D1, $2c258
02C262: 7000                     moveq   #$0, D0
02C264: 4E75                     rts
02C266: 2813                     move.l  (A3), D4
02C268: 3410                     move.w  (A0), D2
02C26A: 0242000F                 andi.w  #$f, D2
02C26E: 343B2320002E             move.w  ($2e,PC,D2.w*2), D2
02C274: 6B1C                     bmi     $2c292
02C276: 0300                     btst    D1, D0
02C278: 6712                     beq     $2c28c
02C27A: 363301520070             move.w  ([A3],$70), D3
02C280: 9602                     sub.b   D2, D3
02C282: 06030020                 addi.b  #$20, D3
02C286: 0C030040                 cmpi.b  #$40, D3
02C28A: 630C                     bls     $2c298
02C28C: 588B                     addq.l  #4, A3
02C28E: 51C9FFE6                 dbra    D1, $2c276
02C292: 2644                     movea.l D4, A3
02C294: 70FF                     moveq   #-$1, D0
02C296: 4E75                     rts
02C298: 2653                     movea.l (A3), A3
02C29A: 70FF                     moveq   #-$1, D0
02C29C: 4E75                     rts

; ROM DATA 0x02c29e..0x02c2be exclusive: 16 signed direction words indexed by active-low direction bits
; SHA256 02515b18ff1b15e6c7b3740b8b8d225048bacfedef454d97de1a9cfe44699f73
02C29E: FFFFFFFFFFFFFFFFFFFF00A000600080 dc.b $FF, $FF, $FF, $FF, $FF, $FF, $FF, $FF, $FF, $FF, $00, $A0, $00, $60, $00, $80
02C2AE: FFFF00E000200000FFFF00C00040FFFF dc.b $FF, $FF, $00, $E0, $00, $20, $00, $00, $FF, $FF, $00, $C0, $00, $40, $FF, $FF

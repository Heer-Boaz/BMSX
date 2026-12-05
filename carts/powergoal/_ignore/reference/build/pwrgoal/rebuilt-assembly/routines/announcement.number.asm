; Eén-/tweecijferig nummer of minteken
; C: logic/recovered_announcement.c :: number
; Contract: internal-helper; source SHA256: c250ab24f01790499ed01470f51d858df244c0308d6a759e3260fc7c6ed7d5f1
; Program SHA256: 3e8f8cfb966374c0941b50931986ef3ab346eab99a86c07e055c1386a4e9ed2d
; Entries: 0x005daa
; 
; Validation: build/pwrgoal/announcement/validation.json [historical attestation only; original execution not repeated]
;

; Code interval begins at 0x005daa
005DAA: 48C0                     ext.l   D0
005DAC: 6A08                     bpl     $5db6
005DAE: 43F900048948             lea     $48948.l, A1
005DB4: 602A                     bra     $5de0
005DB6: 0C400063                 cmpi.w  #$63, D0
005DBA: 6302                     bls     $5dbe
005DBC: 7063                     moveq   #$63, D0
005DBE: 80FC000A                 divu.w  #$a, D0
005DC2: 6716                     beq     $5dda
005DC4: 227B04BC                 movea.l (-$44,PC,D0.w*4), A1
005DC8: 3001                     move.w  D1, D0
005DCA: 2200                     move.l  D0, D1
005DCC: 2F08                     move.l  A0, -(A7)
005DCE: 4EB83664                 jsr     $3664.w
005DD2: 205F                     movea.l (A7)+, A0
005DD4: 41E8FFF0                 lea     (-$10,A0), A0
005DD8: 2001                     move.l  D1, D0
005DDA: 4840                     swap    D0
005DDC: 227B04A4                 movea.l (-$5c,PC,D0.w*4), A1
005DE0: 3001                     move.w  D1, D0
005DE2: 4EF83664                 jmp     $3664.w

; ROM DATA 0x005d82..0x005daa exclusive: Tien oorspronkelijke cijferrecordpointers
; SHA256 499e8c2af1d9963dd086534a119a3304d500c937a358056b19e40f72f74ee311
005D82: 000488680004886E00048894000488A8 dc.l $00048868, $0004886E, $00048894, $000488A8
005D92: 000488BE000488D0000488DE000488EE dc.l $000488BE, $000488D0, $000488DE, $000488EE
005DA2: 0004890C0004892C                 dc.l $0004890C, $0004892C

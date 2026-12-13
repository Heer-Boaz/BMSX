; Original logo, team/personal name, shirt number, player and goal/foul count
; C: logic/recovered_goal_result.c :: details
; Contract: factored-helper; source SHA256: fce5cb18a2e72a76c0db46b8cb35307f590df8a54b0d1b4c8abe55f8be0d2c70
; Program SHA256: 3e8f8cfb966374c0941b50931986ef3ab346eab99a86c07e055c1386a4e9ed2d
; Entries: 0x041898, 0x043168, 0x04336a
; Exact customMAX/personal flags and signed comparisons.44 logo selector slots include the special personal slot;43 ordinary three-character abbreviations exist. String bytes and palette/stylewords are taken from ROM/actual RAM, never retyped display labels.
; Validation: build/pwrgoal/goal-result/validation.json [historical attestation only; original execution not repeated]
;

; Code interval begins at 0x041898
041898: 0C40002B                 cmpi.w  #$2b, D0
04189C: 6F06                     ble     $418a4
04189E: 43FA0132                 lea     ($132,PC) ; ($419d2), A1
0418A2: 6006                     bra     $418aa
0418A4: 43FB0520FF46             lea     (-$ba,PC,D0.w*4), A1
0418AA: 1C19                     move.b  (A1)+, D6
0418AC: 6704                     beq     $418b2
0418AE: 3106                     move.w  D6, -(A0)
0418B0: 60F8                     bra     $418aa
0418B2: 4E75                     rts

; Code interval begins at 0x043168
043168: 43FAFF48                 lea     (-$b8,PC) ; ($430b2), A1
04316C: 0C40002B                 cmpi.w  #$2b, D0
043170: 6F02                     ble     $43174
043172: 7000                     moveq   #$0, D0
043174: 22710400                 movea.l (A1,D0.w*4), A1
043178: 3001                     move.w  D1, D0
04317A: 4EF83664                 jmp     $3664.w

; Code interval begins at 0x04336a
04336A: 41F9006102B0             lea     $6102b0.l, A0
043370: 303201610066             move.w  ([$66,A2]), D0
043376: 3400                     move.w  D0, D2
043378: 0C400019                 cmpi.w  #$19, D0
04337C: 660A                     bne     $43388
04337E: 0CAD4D41580021C7         cmpi.l  #$4d415800, ($21c7,A5)
043386: 660E                     bne     $43396
043388: 0C32000101620066005E     cmpi.b  #$1, ([$66,A2],$5e)
043392: 6D04                     blt     $43398
043394: 702B                     moveq   #$2b, D0
043396: 5848                     addq.w  #4, A0
043398: 323CC408                 move.w  #$c408, D1
04339C: 4EBAFDCA                 jsr     (-$236,PC) ; ($43168)
0433A0: 3002                     move.w  D2, D0
0433A2: 0C400019                 cmpi.w  #$19, D0
0433A6: 6610                     bne     $433b8
0433A8: 0CAD4D41580021C7         cmpi.l  #$4d415800, ($21c7,A5)
0433B0: 6706                     beq     $433b8
0433B2: 43ED21C7                 lea     ($21c7,A5), A1
0433B6: 6016                     bra     $433ce
0433B8: 0C32000101620066005E     cmpi.b  #$1, ([$66,A2],$5e)
0433C2: 6D36                     blt     $433fa
0433C4: 43ED21BC                 lea     ($21bc,A5), A1
0433C8: 6604                     bne     $433ce
0433CA: 43FA0024                 lea     ($24,PC) ; ($433f0), A1
0433CE: 41F90061C5AE             lea     $61c5ae.l, A0
0433D4: 3C3C9400                 move.w  #$9400, D6
0433D8: 4EB8269C                 jsr     $269c.w
0433DC: 41F90061C52E             lea     $61c52e.l, A0
0433E2: 1C3C004E                 move.b  #$4e, D6
0433E6: 3106                     move.w  D6, -(A0)
0433E8: 1C3C004F                 move.b  #$4f, D6
0433EC: 3106                     move.w  D6, -(A0)
0433EE: 6018                     bra     $43408

; Code interval begins at 0x0433fa
0433FA: 41F90061C52A             lea     $61c52a.l, A0
043400: 3C3C9400                 move.w  #$9400, D6
043404: 4EBAE492                 jsr     (-$1b6e,PC) ; ($41898)
043408: 302A0026                 move.w  ($26,A2), D0
04340C: 1C3C003A                 move.b  #$3a, D6
043410: 3106                     move.w  D6, -(A0)
043412: 4EBA00AA                 jsr     ($aa,PC) ; ($434be)
043416: 41F90061C428             lea     $61c428.l, A0
04341C: 4EBAE5C8                 jsr     (-$1a38,PC) ; ($419e6)
043420: 41F90061C32E             lea     $61c32e.l, A0
043426: 43D4                     lea     (A4), A1
043428: 4EB8269C                 jsr     $269c.w
04342C: 2007                     move.l  D7, D0
04342E: 4840                     swap    D0
043430: 4EBA008C                 jsr     ($8c,PC) ; ($434be)
043434: 41FAFD48                 lea     (-$2b8,PC) ; ($4317e), A0
043438: 303C0408                 move.w  #$408, D0
04343C: 223C00040010             move.l  #$40010, D1
043442: 4EB838F8                 jsr     $38f8.w
043446: 7008                     moveq   #$8, D0
043448: 7202                     moveq   #$2, D1
04344A: 4EB838EA                 jsr     $38ea.w

; ROM DATA 0x0430b2..0x043162 exclusive: 44 original country/personal logo pointers
; SHA256 9e2ef33dd372efa1bd7724b58f596ff7dc54c72517477e4504da2a9ba8b5d68b
0430B2: 0004DFB60004DFC20004DFCE0004DFDA dc.l $0004DFB6, $0004DFC2, $0004DFCE, $0004DFDA
0430C2: 0004DFE60004DFF20004DFFE0004E00A dc.l $0004DFE6, $0004DFF2, $0004DFFE, $0004E00A
0430D2: 0004E0160004E0220004E02E0004E03A dc.l $0004E016, $0004E022, $0004E02E, $0004E03A
0430E2: 0004E0460004E0520004E05E0004E06A dc.l $0004E046, $0004E052, $0004E05E, $0004E06A
0430F2: 0004E0760004E0820004E08E0004E09A dc.l $0004E076, $0004E082, $0004E08E, $0004E09A
043102: 0004E0A60004E0B20004E0BE0004E0CA dc.l $0004E0A6, $0004E0B2, $0004E0BE, $0004E0CA
043112: 0004E0D60004E1BA0004E0E20004E0EE dc.l $0004E0D6, $0004E1BA, $0004E0E2, $0004E0EE
043122: 0004E0FA0004E1060004E1120004E11E dc.l $0004E0FA, $0004E106, $0004E112, $0004E11E
043132: 0004E12A0004E1360004E1420004E14E dc.l $0004E12A, $0004E136, $0004E142, $0004E14E
043142: 0004E15A0004E1660004E1720004E17E dc.l $0004E15A, $0004E166, $0004E172, $0004E17E
043152: 0004E18A0004E1960004E1A20004E1AE dc.l $0004E18A, $0004E196, $0004E1A2, $0004E1AE

; ROM DATA 0x0417ec..0x041898 exclusive: 43 null-terminated three-character country abbreviations
; SHA256 ece4da19bd829e8a5345d059e0815eefe33bc5cf485c3b2736779276eda95f6e
0417EC: 47455200415247004954410042524100 dc.b $47, $45, $52, $00, $41, $52, $47, $00, $49, $54, $41, $00, $42, $52, $41, $00
0417FC: 484F4C00455350004652410055525500 dc.b $48, $4F, $4C, $00, $45, $53, $50, $00, $46, $52, $41, $00, $55, $52, $55, $00
04180C: 535745005041520052555300434D5200 dc.b $53, $57, $45, $00, $50, $41, $52, $00, $52, $55, $53, $00, $43, $4D, $52, $00
04181C: 42454C0049524C00434F4C0047524500 dc.b $42, $45, $4C, $00, $49, $52, $4C, $00, $43, $4F, $4C, $00, $47, $52, $45, $00
04182C: 46494E00504F4C00555341004A504E00 dc.b $46, $49, $4E, $00, $50, $4F, $4C, $00, $55, $53, $41, $00, $4A, $50, $4E, $00
04183C: 41555400454E470053434F0053554900 dc.b $41, $55, $54, $00, $45, $4E, $47, $00, $53, $43, $4F, $00, $53, $55, $49, $00
04184C: 44454E004D415800504F520049525100 dc.b $44, $45, $4E, $00, $4D, $41, $58, $00, $50, $4F, $52, $00, $49, $52, $51, $00
04185C: 4B4F52004E47520042554C00524F4D00 dc.b $4B, $4F, $52, $00, $4E, $47, $52, $00, $42, $55, $4C, $00, $52, $4F, $4D, $00
04186C: 434956004E4F520043414E00424F4C00 dc.b $43, $49, $56, $00, $4E, $4F, $52, $00, $43, $41, $4E, $00, $42, $4F, $4C, $00
04187C: 4D4558004D41520045435500574C5300 dc.b $4D, $45, $58, $00, $4D, $41, $52, $00, $45, $43, $55, $00, $57, $4C, $53, $00
04188C: 534155004348490041555300         dc.b $53, $41, $55, $00, $43, $48, $49, $00, $41, $55, $53, $00

; ROM DATA 0x0419d2..0x0419e6 exclusive: Original out-of-range country text
; SHA256 f7493426e98af0326dfbe7ac3021a935c1ef1a2fca00daee212a352911cdc06d
0419D2: 556E646566696E6564205445414D204E dc.b $55, $6E, $64, $65, $66, $69, $6E, $65, $64, $20, $54, $45, $41, $4D, $20, $4E
0419E2: 6F2E00FF                         dc.b $6F, $2E, $00, $FF

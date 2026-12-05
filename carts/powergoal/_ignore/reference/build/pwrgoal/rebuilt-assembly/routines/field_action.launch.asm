; Direct uncurved pass/shot release and exactly one sound
; C: logic/recovered_field_action.c :: launch
; Contract: factored-helper; source SHA256: 0a7a171f044874e4594e2aa2da29dbc3fc3c0290e075ed36a32528f8f00aeb55
; Program SHA256: 3e8f8cfb966374c0941b50931986ef3ab346eab99a86c07e055c1386a4e9ed2d
; Entries: 0x0327f6
; Nonzero variantWORD+8a calls303ba shot-angle adjustment, then low shot (speed40,verticalfff40000) ifbuttonbit4, otherwise(speed42,vertical00170000). Zero variant uses pass distance500/speed22 ifbuttonbit5, otherwise900/2a. Entries2afa6/2b0e2 clear curve and request exactly one69/68 sound; they do not call the curved wrappers32f92/32f42. Actor possession is checked by the327aa loop before release.
; Validation: build/pwrgoal/field-action/validation.json [historical attestation only; original execution not repeated]
;

; Code interval begins at 0x0327f6
0327F6: 4A6A008A                 tst.w   ($8a,A2)
0327FA: 672C                     beq     $32828
0327FC: 302A005C                 move.w  ($5c,A2), D0
032800: 4EB9000303BA             jsr     $303ba.l
032806: 082A00040029             btst    #$4, ($29,A2)
03280C: 670A                     beq     $32818
03280E: 7240                     moveq   #$40, D1
032810: 243CFFF40000             move.l  #$fff40000, D2
032816: 6008                     bra     $32820
032818: 7242                     moveq   #$42, D1
03281A: 243C00170000             move.l  #$170000, D2
032820: 4EB90002AFA6             jsr     $2afa6.l
032826: 6020                     bra     $32848
032828: 302A005C                 move.w  ($5c,A2), D0
03282C: 082A00050029             btst    #$5, ($29,A2)
032832: 6708                     beq     $3283c
032834: 323C0500                 move.w  #$500, D1
032838: 7422                     moveq   #$22, D2
03283A: 6006                     bra     $32842
03283C: 323C0900                 move.w  #$900, D1
032840: 742A                     moveq   #$2a, D2
032842: 4EB90002B0E2             jsr     $2b0e2.l

; Original controller-name and relative roster-name selection
; C: logic/recovered_goal_result.c :: player_name
; Contract: factored-helper; source SHA256: fce5cb18a2e72a76c0db46b8cb35307f590df8a54b0d1b4c8abe55f8be0d2c70
; Program SHA256: 3e8f8cfb966374c0941b50931986ef3ab346eab99a86c07e055c1386a4e9ed2d
; Entries: 0x041942, 0x0419e6
; Actorbyte0 bit1, signed controllerword+10 and index+12 select a controller name; the index0..3 is scaled by4. Other paths use actual country/RAM relative player-name tables and actor ordinal.
; Validation: build/pwrgoal/goal-result/validation.json [historical attestation only; original execution not repeated]
;

; Code interval begins at 0x041942
041942: 08120001                 btst    #$1, (A2)
041946: 6700009E                 beq     $419e6
04194A: 302A0010                 move.w  ($10,A2), D0
04194E: 6B000096                 bmi     $419e6
041952: 302A0012                 move.w  ($12,A2), D0
041956: 227B04DA                 movea.l (-$26,PC,D0.w*4), A1
04195A: 4A6D0090                 tst.w   ($90,A5)
04195E: 6702                     beq     $41962
041960: 6104                     bsr     $41966
041962: 6000FF46                 bra     $418aa

; Code interval begins at 0x0419e6
0419E6: 08120001                 btst    #$1, (A2)
0419EA: 6600FF56                 bne     $41942
0419EE: 303201610066             move.w  ([$66,A2]), D0
0419F4: 0C40002B                 cmpi.w  #$2b, D0
0419F8: 6F08                     ble     $41a02
0419FA: 43FAFFD6                 lea     (-$2a,PC) ; ($419d2), A1
0419FE: 6000FEAA                 bra     $418aa
041A02: 0C400019                 cmpi.w  #$19, D0
041A06: 6606                     bne     $41a0e
041A08: 43ED220A                 lea     ($220a,A5), A1
041A0C: 6008                     bra     $41a16
041A0E: 43FB0320FF6C             lea     (-$94,PC,D0.w*2), A1
041A14: D2D1                     adda.w  (A1), A1
041A16: 302A0024                 move.w  ($24,A2), D0
041A1A: 43F10200                 lea     (A1,D0.w*2), A1
041A1E: D2D1                     adda.w  (A1), A1
041A20: 6000FF38                 bra     $4195a

; ROM DATA 0x041932..0x041942 exclusive: Four actual controller-name pointers
; SHA256 ebc180f8d119e3cbbd053db6b402b9a298f791aececc3345cd199544952cb628
041932: 004121D2004121E0004121EE004121FC dc.l $004121D2, $004121E0, $004121EE, $004121FC

; ROM DATA 0x04197c..0x0419d2 exclusive: Original relative country roster-name offsets
; SHA256 6b62d5f95b4270898871f418519ea200e3b45b6b930cceafbacc55a2124cab29
04197C: 00A8011E01A4022202A0030E038C03FC dc.w $00A8, $011E, $01A4, $0222, $02A0, $030E, $038C, $03FC
04198C: 047604F6057205FA066406D8074E07CE dc.w $0476, $04F6, $0572, $05FA, $0664, $06D8, $074E, $07CE
04199C: 085808D0094E09C80A4C0AC20B360BA8 dc.w $0858, $08D0, $094E, $09C8, $0A4C, $0AC2, $0B36, $0BA8
0419AC: 0C160C8A0D060D760DE20E5C0ED80F62 dc.w $0C16, $0C8A, $0D06, $0D76, $0DE2, $0E5C, $0ED8, $0F62
0419BC: 0FE4105610E0115611DA125C12D4134C dc.w $0FE4, $1056, $10E0, $1156, $11DA, $125C, $12D4, $134C
0419CC: 13C2143414B4                     dc.w $13C2, $1434, $14B4

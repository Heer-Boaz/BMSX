; 22b32 oorspronkelijke benaderingsrechthoek, difficulty en human/AI
; C: logic/recovered_keeper_route.c :: chase_area
; Contract: factored-helper; source SHA256: 2659b1ecfd6f11f98d0923a99993dfcc7018e79559d48a27cf57e40250eb8452
; Program SHA256: 3e8f8cfb966374c0941b50931986ef3ab346eab99a86c07e055c1386a4e9ed2d
; Entries: 0x022b32
; Signed word 0x411b9c >= 10 plus team field +0x16 == 0, or global 0x40f7b5 bit6, selects minimum absolute X 0x1700; otherwise 0x1800. Word NEG preserves 0x8000. X is unsigned and inclusive through 0x1c00; Y is signed and inclusive 0x0700..0x1900. Original returns D0.w 0 or ffff. The C membership boolean drives the same N branch. No RAM writes.
; Validation: build/pwrgoal/keeper-route/validation.json [historical attestation only; original execution not repeated]
;

; Code interval begins at 0x01fa98
01FA98: 206A0066                 movea.l ($66,A2), A0
01FA9C: 4A280016                 tst.b   ($16,A0)
01FAA0: 6606                     bne     $1faa8
01FAA2: 7000                     moveq   #$0, D0
01FAA4: 5340                     subq.w  #1, D0
01FAA6: 4E75                     rts
01FAA8: 7000                     moveq   #$0, D0
01FAAA: 4E75                     rts

; Code interval begins at 0x022b32
022B32: 4A40                     tst.w   D0
022B34: 6A02                     bpl     $22b38
022B36: 4440                     neg.w   D0
022B38: 0C6D000A1B9C             cmpi.w  #$a, ($1b9c,A5)
022B3E: 6C02                     bge     $22b42
022B40: 6032                     bra     $22b74
022B42: 48E78080                 movem.l D0/A0, -(A7)
022B46: 4EBACF50                 jsr     (-$30b0,PC) ; ($1fa98)
022B4A: 4CDF0101                 movem.l (A7)+, D0/A0
022B4E: 6B02                     bmi     $22b52
022B50: 6022                     bra     $22b74
022B52: 0C401700                 cmpi.w  #$1700, D0
022B56: 6516                     bcs     $22b6e
022B58: 0C401C00                 cmpi.w  #$1c00, D0
022B5C: 6210                     bhi     $22b6e
022B5E: 0C410700                 cmpi.w  #$700, D1
022B62: 6D0A                     blt     $22b6e
022B64: 0C411900                 cmpi.w  #$1900, D1
022B68: 6E04                     bgt     $22b6e
022B6A: 7000                     moveq   #$0, D0
022B6C: 4E75                     rts
022B6E: 7000                     moveq   #$0, D0
022B70: 5340                     subq.w  #1, D0
022B72: 4E75                     rts
022B74: 082D0006F7B5             btst    #$6, (-$84b,A5)
022B7A: 6702                     beq     $22b7e
022B7C: 601C                     bra     $22b9a
022B7E: 0C401800                 cmpi.w  #$1800, D0
022B82: 65EA                     bcs     $22b6e
022B84: 0C401C00                 cmpi.w  #$1c00, D0
022B88: 62E4                     bhi     $22b6e
022B8A: 0C410700                 cmpi.w  #$700, D1
022B8E: 6DDE                     blt     $22b6e
022B90: 0C411900                 cmpi.w  #$1900, D1
022B94: 6ED8                     bgt     $22b6e
022B96: 7000                     moveq   #$0, D0
022B98: 4E75                     rts
022B9A: 0C401700                 cmpi.w  #$1700, D0
022B9E: 65CE                     bcs     $22b6e
022BA0: 0C401C00                 cmpi.w  #$1c00, D0
022BA4: 62C8                     bhi     $22b6e
022BA6: 0C410700                 cmpi.w  #$700, D1
022BAA: 6DC2                     blt     $22b6e
022BAC: 0C411900                 cmpi.w  #$1900, D1
022BB0: 6EBC                     bgt     $22b6e
022BB2: 7000                     moveq   #$0, D0
022BB4: 4E75                     rts

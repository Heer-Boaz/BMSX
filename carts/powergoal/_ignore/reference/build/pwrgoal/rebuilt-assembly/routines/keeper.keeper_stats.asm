; Keeper: oorspronkelijke statistiekselectie
; C: logic/recovered_keeper.c :: keeper_stats
; Contract: internal-helper; source SHA256: b9b299f47393b81cebb027d62a198fb2f8cb8850df856cbfa2a0b32834f878aa
; Program SHA256: 3e8f8cfb966374c0941b50931986ef3ab346eab99a86c07e055c1386a4e9ed2d
; Entries: 0x01faac, 0x01fac6
; 
; Validation: build/pwrgoal/keeper/validation.json [historical attestation only; original execution not repeated]
;

; Code interval begins at 0x01faac
01FAAC: 4A2D39DE                 tst.b   ($39de,A5)
01FAB0: 6604                     bne     $1fab6
01FAB2: 7000                     moveq   #$0, D0
01FAB4: 4E75                     rts
01FAB6: 4A2D3A5E                 tst.b   ($3a5e,A5)
01FABA: 6604                     bne     $1fac0
01FABC: 7000                     moveq   #$0, D0
01FABE: 4E75                     rts
01FAC0: 7000                     moveq   #$0, D0
01FAC2: 5340                     subq.w  #1, D0
01FAC4: 4E75                     rts
01FAC6: 4EBAFFE4                 jsr     (-$1c,PC) ; ($1faac)
01FACA: 6B4E                     bmi     $1fb1a
01FACC: 4EBAFFCA                 jsr     (-$36,PC) ; ($1fa98)
01FAD0: 6A2A                     bpl     $1fafc
01FAD2: 302D1B9C                 move.w  ($1b9c,A5), D0
01FAD6: 0240001F                 andi.w  #$1f, D0
01FADA: 41FA0042                 lea     ($42,PC) ; ($1fb1e), A0
01FADE: 357006000040             move.w  (A0,D0.w*8), ($40,A2)
01FAE4: 3570060200FA             move.w  ($2,A0,D0.w*8), ($fa,A2)
01FAEA: 32300604                 move.w  ($4,A0,D0.w*8), D1
01FAEE: 15410047                 move.b  D1, ($47,A2)
01FAF2: 32300606                 move.w  ($6,A0,D0.w*8), D1
01FAF6: 154100FC                 move.b  D1, ($fc,A2)
01FAFA: 4E75                     rts
01FAFC: 357C001A0040             move.w  #$1a, ($40,A2)
01FB02: 357C001F00FA             move.w  #$1f, ($fa,A2)
01FB08: 323C0058                 move.w  #$58, D1
01FB0C: 15410047                 move.b  D1, ($47,A2)
01FB10: 323C0048                 move.w  #$48, D1
01FB14: 154100FC                 move.b  D1, ($fc,A2)
01FB18: 4E75                     rts
01FB1A: 7007                     moveq   #$7, D0
01FB1C: 60BC                     bra     $1fada

; ROM DATA 0x01fb1e..0x01fc1e exclusive: 32 statrecords met vier woorden
; SHA256 4bc774e4b9ec2bf9e0a6bf482556fe75b6181365b03c2a5b24f43ea1f3c9fe28
01FB1E: 00120016001C000000120016001E0000 dc.w $0012, $0016, $001C, $0000, $0012, $0016, $001E, $0000
01FB2E: 00130017002000180013001700200018 dc.w $0013, $0017, $0020, $0018, $0013, $0017, $0020, $0018
01FB3E: 001300170020002000140018002C0020 dc.w $0013, $0017, $0020, $0020, $0014, $0018, $002C, $0020
01FB4E: 001400180034002800150019003C0028 dc.w $0014, $0018, $0034, $0028, $0015, $0019, $003C, $0028
01FB5E: 00150019003C00300015001A004C0030 dc.w $0015, $0019, $003C, $0030, $0015, $001A, $004C, $0030
01FB6E: 0016001A005400480016001A005C0048 dc.w $0016, $001A, $0054, $0048, $0016, $001A, $005C, $0048
01FB7E: 0016001B006000580017001B00640058 dc.w $0016, $001B, $0060, $0058, $0017, $001B, $0064, $0058
01FB8E: 0017001B006C00580017001C00740068 dc.w $0017, $001B, $006C, $0058, $0017, $001C, $0074, $0068
01FB9E: 0018001C007C00680018001C00800068 dc.w $0018, $001C, $007C, $0068, $0018, $001C, $0080, $0068
01FBAE: 0018001D00840068001C0020008C0078 dc.w $0018, $001D, $0084, $0068, $001C, $0020, $008C, $0078
01FBBE: 001D0020009000780020002200940078 dc.w $001D, $0020, $0090, $0078, $0020, $0022, $0094, $0078
01FBCE: 00200022009C007800210024009E0088 dc.w $0020, $0022, $009C, $0078, $0021, $0024, $009E, $0088
01FBDE: 00210024009F00880021002400A00088 dc.w $0021, $0024, $009F, $0088, $0021, $0024, $00A0, $0088
01FBEE: 0022002500A100880022002500A40098 dc.w $0022, $0025, $00A1, $0088, $0022, $0025, $00A4, $0098
01FBFE: 0022002500AC00980023002600AC0098 dc.w $0022, $0025, $00AC, $0098, $0023, $0026, $00AC, $0098
01FC0E: 0023002600BC00980023002600C400A8 dc.w $0023, $0026, $00BC, $0098, $0023, $0026, $00C4, $00A8

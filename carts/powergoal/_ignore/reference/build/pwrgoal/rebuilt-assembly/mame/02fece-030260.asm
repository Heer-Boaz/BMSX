02FECE: 0C6A 0D00 0008 cmpi.w  #$d00, ($8,A2)
02FED4: 6D74           blt     $2ff4a
02FED6: 0C6A 1300 0008 cmpi.w  #$1300, ($8,A2)
02FEDC: 6E6C           bgt     $2ff4a
02FEDE: 4A2B 0017      tst.b   ($17,A3)
02FEE2: 670E           beq     $2fef2
02FEE4: 303C 0000      move.w  #$0, D0
02FEE8: 322D 2E38      move.w  ($2e38,A5), D1
02FEEC: 343C 1C00      move.w  #$1c00, D2
02FEF0: 600C           bra     $2fefe
02FEF2: 303C 0080      move.w  #$80, D0
02FEF6: 322D 3938      move.w  ($3938,A5), D1
02FEFA: 343C E400      move.w  #$e400, D2
02FEFE: 0601 0080      addi.b  #-$80, D1
02FF02: 9200           sub.b   D0, D1
02FF04: 0C01 000C      cmpi.b  #$c, D1
02FF08: 6320           bls     $2ff2a
02FF0A: 0C01 00F4      cmpi.b  #-$c, D1
02FF0E: 641A           bcc     $2ff2a
02FF10: 946A 0006      sub.w   ($6,A2), D2
02FF14: 0642 0300      addi.w  #$300, D2
02FF18: 0C42 0600      cmpi.w  #$600, D2
02FF1C: 6376           bls     $2ff94
02FF1E: 0642 0300      addi.w  #$300, D2
02FF22: 0C42 0C00      cmpi.w  #$c00, D2
02FF26: 6368           bls     $2ff90
02FF28: 6062           bra     $2ff8c
02FF2A: 4A01           tst.b   D1
02FF2C: 6B06           bmi     $2ff34
02FF2E: 323C 0D08      move.w  #$d08, D1
02FF32: 6004           bra     $2ff38
02FF34: 323C 12F8      move.w  #$12f8, D1
02FF38: 3002           move.w  D2, D0
02FF3A: 906A 0006      sub.w   ($6,A2), D0
02FF3E: 926A 0008      sub.w   ($8,A2), D1
02FF42: 4EB9 0002 BC3A jsr     $2bc3a.l
02FF48: 6042           bra     $2ff8c
02FF4A: 303C 1C00      move.w  #$1c00, D0
02FF4E: 322D 2DD0      move.w  ($2dd0,A5), D1
02FF52: 4A2B 0017      tst.b   ($17,A3)
02FF56: 6608           bne     $2ff60
02FF58: 303C E400      move.w  #$e400, D0
02FF5C: 322D 38D0      move.w  ($38d0,A5), D1
02FF60: B26A 0008      cmp.w   ($8,A2), D1
02FF64: 6D06           blt     $2ff6c
02FF66: 323C 0E20      move.w  #$e20, D1
02FF6A: 6004           bra     $2ff70
02FF6C: 323C 11E0      move.w  #$11e0, D1
02FF70: 906A 0006      sub.w   ($6,A2), D0
02FF74: 926A 0008      sub.w   ($8,A2), D1
02FF78: 4EB9 0002 BC1C jsr     $2bc1c.l
02FF7E: 142D E861      move.b  (-$179f,A5), D2
02FF82: EA02           asr.b   #5, D2
02FF84: D002           add.b   D2, D0
02FF86: 0C41 0600      cmpi.w  #$600, D1
02FF8A: 6304           bls     $2ff90
02FF8C: 7202           moveq   #$2, D1
02FF8E: 4E75           rts
02FF90: 7201           moveq   #$1, D1
02FF92: 4E75           rts
02FF94: 7200           moveq   #$0, D1
02FF96: 4E75           rts
02FF98: 4CAA 0003 0006 movem.w ($6,A2), D0-D1
02FF9E: 4A2B 0017      tst.b   ($17,A3)
02FFA2: 6602           bne     $2ffa6
02FFA4: 4440           neg.w   D0
02FFA6: 0C40 0E00      cmpi.w  #$e00, D0
02FFAA: 6D1C           blt     $2ffc8
02FFAC: 0C40 1000      cmpi.w  #$1000, D0
02FFB0: 6F06           ble     $2ffb8
02FFB2: 0C40 1400      cmpi.w  #$1400, D0
02FFB6: 6D10           blt     $2ffc8
02FFB8: 0C41 0A00      cmpi.w  #$a00, D1
02FFBC: 6F06           ble     $2ffc4
02FFBE: 0C41 1600      cmpi.w  #$1600, D1
02FFC2: 6D04           blt     $2ffc8
02FFC4: 70FF           moveq   #-$1, D0
02FFC6: 4E75           rts
02FFC8: 7000           moveq   #$0, D0
02FFCA: 4E75           rts
02FFCC: 303C 1700      move.w  #$1700, D0
02FFD0: 4A2B 0017      tst.b   ($17,A3)
02FFD4: 6602           bne     $2ffd8
02FFD6: 4440           neg.w   D0
02FFD8: 323C 1000      move.w  #$1000, D1
02FFDC: 906A 0006      sub.w   ($6,A2), D0
02FFE0: 926A 0008      sub.w   ($8,A2), D1
02FFE4: 4EB9 0002 BC1C jsr     $2bc1c.l
02FFEA: 142D E860      move.b  (-$17a0,A5), D2
02FFEE: 4882           ext.w   D2
02FFF0: D442           add.w   D2, D2
02FFF2: 162D E861      move.b  (-$179f,A5), D3
02FFF6: 4883           ext.w   D3
02FFF8: E543           asl.w   #2, D3
02FFFA: D443           add.w   D3, D2
02FFFC: D242           add.w   D2, D1
02FFFE: 357C 002C 008A move.w  #$2c, ($8a,A2)
030004: 3541 008C      move.w  D1, ($8c,A2)
030008: 0600 0010      addi.b  #$10, D0
03000C: 0240 00E0      andi.w  #$e0, D0
030010: 4E75           rts
030012: 3013           move.w  (A3), D0
030014: 207B 0520 0546 movea.l ($546,PC,D0.w*4), A0
03001A: 302A 0024      move.w  ($24,A2), D0
03001E: E548           lsl.w   #2, D0
030020: D06B 0058      add.w   ($58,A3), D0
030024: 3030 0200      move.w  (A0,D0.w*2), D0
030028: 6B3A           bmi     $30064
03002A: 206B 004C      movea.l ($4c,A3), A0
03002E: 41F0 0000      lea     (A0,D0.w), A0
030032: 3010           move.w  (A0), D0
030034: 6B2E           bmi     $30064
030036: 0800 0000      btst    #$0, D0
03003A: 6728           beq     $30064
03003C: 0C68 0300 0072 cmpi.w  #$300, ($72,A0)
030042: 6520           bcs     $30064
030044: 4A6A 0078      tst.w   ($78,A2)
030048: 6B1A           bmi     $30064
03004A: 3028 0070      move.w  ($70,A0), D0
03004E: 906A 007E      sub.w   ($7e,A2), D0
030052: 0600 0010      addi.b  #$10, D0
030056: 0C00 0020      cmpi.b  #$20, D0
03005A: 6308           bls     $30064
03005C: 2548 00C8      move.l  A0, ($c8,A2)
030060: 7001           moveq   #$1, D0
030062: 4E75           rts
030064: 102D E860      move.b  (-$17a0,A5), D0
030068: 0240 001F      andi.w  #$1f, D0
03006C: 0C40 0008      cmpi.w  #$8, D0
030070: 6240           bhi     $300b2
030072: 226B 002C      movea.l ($2c,A3), A1
030076: B3C8           cmpa.l  A0, A1
030078: 6734           beq     $300ae
03007A: 3011           move.w  (A1), D0
03007C: 6B30           bmi     $300ae
03007E: 0800 0000      btst    #$0, D0
030082: 672A           beq     $300ae
030084: 0C68 0300 0072 cmpi.w  #$300, ($72,A0)
03008A: 6522           bcs     $300ae
03008C: 3029 0070      move.w  ($70,A1), D0
030090: 0600 0050      addi.b  #$50, D0
030094: 4A2B 0017      tst.b   ($17,A3)
030098: 6704           beq     $3009e
03009A: 0600 0080      addi.b  #-$80, D0
03009E: 0C00 00A0      cmpi.b  #-$60, D0
0300A2: 630A           bls     $300ae
0300A4: 2049           movea.l A1, A0
0300A6: 2548 00C8      move.l  A0, ($c8,A2)
0300AA: 7002           moveq   #$2, D0
0300AC: 4E75           rts
0300AE: 7003           moveq   #$3, D0
0300B0: 4E75           rts
0300B2: 7000           moveq   #$0, D0
0300B4: 4E75           rts
0300B6: 206A 00C8      movea.l ($c8,A2), A0
0300BA: 3028 0072      move.w  ($72,A0), D0
0300BE: 0640 0100      addi.w  #$100, D0
0300C2: 0240 FF00      andi.w  #$ff00, D0
0300C6: 0C40 0F00      cmpi.w  #$f00, D0
0300CA: 6306           bls     $300d2
0300CC: 303C 0F00      move.w  #$f00, D0
0300D0: 600A           bra     $300dc
0300D2: 0C40 0400      cmpi.w  #$400, D0
0300D6: 6204           bhi     $300dc
0300D8: 303C 0400      move.w  #$400, D0
0300DC: 357C 0028 008A move.w  #$28, ($8a,A2)
0300E2: 3540 008C      move.w  D0, ($8c,A2)
0300E6: 3028 0070      move.w  ($70,A0), D0
0300EA: 0600 0090      addi.b  #-$70, D0
0300EE: 0240 00E0      andi.w  #$e0, D0
0300F2: 4E75           rts
0300F4: 102D E860      move.b  (-$17a0,A5), D0
0300F8: 4880           ext.w   D0
0300FA: E840           asr.w   #4, D0
0300FC: 122D E861      move.b  (-$179f,A5), D1
030100: 4881           ext.w   D1
030102: E841           asr.w   #4, D1
030104: 4A2B 0017      tst.b   ($17,A3)
030108: 6606           bne     $30110
03010A: 0440 0400      subi.w  #$400, D0
03010E: 6004           bra     $30114
030110: 0640 0400      addi.w  #$400, D0
030114: D068 0006      add.w   ($6,A0), D0
030118: D268 0008      add.w   ($8,A0), D1
03011C: 906A 0006      sub.w   ($6,A2), D0
030120: 926A 0008      sub.w   ($8,A2), D1
030124: 4EB9 0002 BC1C jsr     $2bc1c.l
03012A: 0600 0010      addi.b  #$10, D0
03012E: 0240 00E0      andi.w  #$e0, D0
030132: 0C41 0E80      cmpi.w  #$e80, D1
030136: 6306           bls     $3013e
030138: 323C 0E80      move.w  #$e80, D1
03013C: 600A           bra     $30148
03013E: 0C41 0340      cmpi.w  #$340, D1
030142: 6404           bcc     $30148
030144: 323C 0340      move.w  #$340, D1
030148: 357C 0028 008A move.w  #$28, ($8a,A2)
03014E: 3541 008C      move.w  D1, ($8c,A2)
030152: 4E75           rts
030154: 41ED 3A74      lea     ($3a74,A5), A0
030158: 4A2B 0017      tst.b   ($17,A3)
03015C: 6704           beq     $30162
03015E: 41ED 39F4      lea     ($39f4,A5), A0
030162: 342D 1B9C      move.w  ($1b9c,A5), D2
030166: D46B 001A      add.w   ($1a,A3), D2
03016A: E74A           lsl.w   #3, D2
03016C: 0642 0400      addi.w  #$400, D2
030170: 2258           movea.l (A0)+, A1
030172: B469 0072      cmp.w   ($72,A1), D2
030176: 6546           bcs     $301be
030178: 3229 0070      move.w  ($70,A1), D1
03017C: 9200           sub.b   D0, D1
03017E: 0641 0090      addi.w  #$90, D1
030182: 0241 00E0      andi.w  #$e0, D1
030186: 2250           movea.l (A0), A1
030188: B469 0072      cmp.w   ($72,A1), D2
03018C: 6510           bcs     $3019e
03018E: 3429 0070      move.w  ($70,A1), D2
030192: 9400           sub.b   D0, D2
030194: 0642 0090      addi.w  #$90, D2
030198: 0242 00E0      andi.w  #$e0, D2
03019C: 6002           bra     $301a0
03019E: 7400           moveq   #$0, D2
0301A0: E249           lsr.w   #1, D1
0301A2: E84A           lsr.w   #4, D2
0301A4: D242           add.w   D2, D1
0301A6: 323B 1120 00B8 move.w  ($b8,PC,D1.w), D1
0301AC: 6A0E           bpl     $301bc
0301AE: 7240           moveq   #$40, D1
0301B0: 082D 0000 E860 btst    #$0, (-$17a0,A5)
0301B6: 6604           bne     $301bc
0301B8: 323C 00C0      move.w  #$c0, D1
0301BC: D001           add.b   D1, D0
0301BE: 0640 0010      addi.w  #$10, D0
0301C2: 0240 00E0      andi.w  #$e0, D0
0301C6: 322A 0008      move.w  ($8,A2), D1
0301CA: 0C41 0500      cmpi.w  #$500, D1
0301CE: 6E16           bgt     $301e6
0301D0: 0C00 0080      cmpi.b  #-$80, D0
0301D4: 6338           bls     $3020e
0301D6: 0C00 00C0      cmpi.b  #-$40, D0
0301DA: 6726           beq     $30202
0301DC: 0600 003F      addi.b  #$3f, D0
0301E0: 0200 0080      andi.b  #$80, D0
0301E4: 6028           bra     $3020e
0301E6: 0C41 1B00      cmpi.w  #$1b00, D1
0301EA: 6D22           blt     $3020e
0301EC: 0C00 0080      cmpi.b  #-$80, D0
0301F0: 641C           bcc     $3020e
0301F2: 0C00 0040      cmpi.b  #$40, D0
0301F6: 670A           beq     $30202
0301F8: 0600 003F      addi.b  #$3f, D0
0301FC: 0240 0080      andi.w  #$80, D0
030200: 600C           bra     $3020e
030202: 7000           moveq   #$0, D0
030204: 4A2B 0017      tst.b   ($17,A3)
030208: 6604           bne     $3020e
03020A: 303C 0080      move.w  #$80, D0
03020E: 342A 0006      move.w  ($6,A2), D2
030212: 0C42 1980      cmpi.w  #$1980, D2
030216: 6D14           blt     $3022c
030218: 0C00 0040      cmpi.b  #$40, D0
03021C: 6506           bcs     $30224
03021E: 0C00 00C0      cmpi.b  #-$40, D0
030222: 6308           bls     $3022c
030224: 4A2B 0017      tst.b   ($17,A3)
030228: 661A           bne     $30244
03022A: 6024           bra     $30250
03022C: 0C42 E680      cmpi.w  #-$1980, D2
030230: 6E2C           bgt     $3025e
030232: 0C00 0040      cmpi.b  #$40, D0
030236: 6326           bls     $3025e
030238: 0C00 00C0      cmpi.b  #-$40, D0
03023C: 6420           bcc     $3025e
03023E: 4A2B 0017      tst.b   ($17,A3)
030242: 660C           bne     $30250
030244: 0C41 0D00      cmpi.w  #$d00, D1
030248: 6D06           blt     $30250
03024A: 0C41 1300      cmpi.w  #$1300, D1
03024E: 6F0E           ble     $3025e
030250: 0C41 1000      cmpi.w  #$1000, D1
030254: 6E04           bgt     $3025a
030256: 7040           moveq   #$40, D0
030258: 6004           bra     $3025e
03025A: 303C 00C0      move.w  #$c0, D0
03025E: 4E75           rts

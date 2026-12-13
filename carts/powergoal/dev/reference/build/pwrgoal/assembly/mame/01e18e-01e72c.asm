01E18E: 357C FFFF 0058      move.w  #$ffff, ($58,A2)
01E194: 426A 005A           clr.w   ($5a,A2)
01E198: 0892 0005           bclr    #$5, (A2)
01E19C: 0892 0007           bclr    #$7, (A2)
01E1A0: 4A16                tst.b   (A6)
01E1A2: 672C                beq     $1e1d0
01E1A4: 4A6D FC48           tst.w   (-$3b8,A5)
01E1A8: 660A                bne     $1e1b4
01E1AA: 257C 0002 18DC 00E6 move.l  #$218dc, ($e6,A2)
01E1B2: 601A                bra     $1e1ce
01E1B4: 0C6D 0001 FC48      cmpi.w  #$1, (-$3b8,A5)
01E1BA: 660A                bne     $1e1c6
01E1BC: 257C 0002 18F8 00E6 move.l  #$218f8, ($e6,A2)
01E1C4: 6008                bra     $1e1ce
01E1C6: 257C 0002 1914 00E6 move.l  #$21914, ($e6,A2)
01E1CE: 602A                bra     $1e1fa
01E1D0: 4A6D FC48           tst.w   (-$3b8,A5)
01E1D4: 660A                bne     $1e1e0
01E1D6: 257C 0002 18AC 00E6 move.l  #$218ac, ($e6,A2)
01E1DE: 601A                bra     $1e1fa
01E1E0: 0C6D 0001 FC48      cmpi.w  #$1, (-$3b8,A5)
01E1E6: 660A                bne     $1e1f2
01E1E8: 257C 0002 18BC 00E6 move.l  #$218bc, ($e6,A2)
01E1F0: 6008                bra     $1e1fa
01E1F2: 257C 0002 18CC 00E6 move.l  #$218cc, ($e6,A2)
01E1FA: 302A 0070           move.w  ($70,A2), D0
01E1FE: 0600 0010           addi.b  #$10, D0
01E202: EA48                lsr.w   #5, D0
01E204: 3540 00EC           move.w  D0, ($ec,A2)
01E208: 4EBA 46D8           jsr     ($46d8,PC) ; ($228e2)
01E20C: 4EBA 319C           jsr     ($319c,PC) ; ($213aa)
01E210: 6A0C                bpl     $1e21e
01E212: 4EB9 0002 B22A      jsr     $2b22a.l
01E218: 1B7C 00FF 015D      move.b  #$ff, ($15d,A5)
01E21E: 4A2E 0035           tst.b   ($35,A6)
01E222: 6710                beq     $1e234
01E224: 357C 0007 00E2      move.w  #$7, ($e2,A2)
01E22A: 257C 0001 E234 00DE move.l  #$1e234, ($de,A2)
01E232: 4E75                rts
01E234: 082D 0004 3B48      btst    #$4, ($3b48,A5)
01E23A: 672A                beq     $1e266
01E23C: 4CAD 0003 3B4E      movem.w ($3b4e,A5), D0-D1
01E242: 4EBA 49C2           jsr     ($49c2,PC) ; ($22c06)
01E246: 6B1E                bmi     $1e266
01E248: 4EBA 4CA0           jsr     ($4ca0,PC) ; ($22eea)
01E24C: 0C2E 0048 0003      cmpi.b  #$48, ($3,A6)
01E252: 6700 00BE           beq     $1e312
01E256: 357C 0002 00E2      move.w  #$2, ($e2,A2)
01E25C: 257C 0001 E266 00DE move.l  #$1e266, ($de,A2)
01E264: 4E75                rts
01E266: 082D 0005 3B48      btst    #$5, ($3b48,A5)
01E26C: 6628                bne     $1e296
01E26E: 082A 0006 0001      btst    #$6, ($1,A2)
01E274: 6710                beq     $1e286
01E276: 257C 0001 D914 00DE move.l  #$1d914, ($de,A2)
01E27E: 157C 0005 00DE      move.b  #$5, ($de,A2)
01E284: 4E75                rts
01E286: 357C 0001 00E2      move.w  #$1, ($e2,A2)
01E28C: 257C 0001 E296 00DE move.l  #$1e296, ($de,A2)
01E294: 4E75                rts
01E296: 4EBA 4984           jsr     ($4984,PC) ; ($22c1c)
01E29A: 48AE 0003 0006      movem.w D0-D1, ($6,A6)
01E2A0: 0C2E 00FF 0003      cmpi.b  #-$1, ($3,A6)
01E2A6: 6728                beq     $1e2d0
01E2A8: 0C2E 0010 0003      cmpi.b  #$10, ($3,A6)
01E2AE: 6D20                blt     $1e2d0
01E2B0: 4CAD 0003 3B4E      movem.w ($3b4e,A5), D0-D1
01E2B6: 4EBA 494E           jsr     ($494e,PC) ; ($22c06)
01E2BA: 6B14                bmi     $1e2d0
01E2BC: 4EBA 4F10           jsr     ($4f10,PC) ; ($231ce)
01E2C0: 357C 0002 00E2      move.w  #$2, ($e2,A2)
01E2C6: 257C 0001 E2D0 00DE move.l  #$1e2d0, ($de,A2)
01E2CE: 4E75                rts
01E2D0: 0C6D 0020 3B6A      cmpi.w  #$20, ($3b6a,A5)
01E2D6: 6C3A                bge     $1e312
01E2D8: 4A6D 1B88           tst.w   ($1b88,A5)
01E2DC: 6A34                bpl     $1e312
01E2DE: 4CAD 0003 3B4E      movem.w ($3b4e,A5), D0-D1
01E2E4: 4EBA 48F8           jsr     ($48f8,PC) ; ($22bde)
01E2E8: 6B28                bmi     $1e312
01E2EA: 4CAD 0003 3B4E      movem.w ($3b4e,A5), D0-D1
01E2F0: 906A 0006           sub.w   ($6,A2), D0
01E2F4: 926A 0008           sub.w   ($8,A2), D1
01E2F8: 4EB8 4EA8           jsr     $4ea8.w
01E2FC: 0C41 0600           cmpi.w  #$600, D1
01E300: 6E10                bgt     $1e312
01E302: 357C 0005 00E2      move.w  #$5, ($e2,A2)
01E308: 257C 0001 E312 00DE move.l  #$1e312, ($de,A2)
01E310: 4E75                rts
01E312: 302D 1B84           move.w  ($1b84,A5), D0
01E316: 322D 1B86           move.w  ($1b86,A5), D1
01E31A: 4EBA 476A           jsr     ($476a,PC) ; ($22a86)
01E31E: 906A 0006           sub.w   ($6,A2), D0
01E322: 926A 0008           sub.w   ($8,A2), D1
01E326: 4EB8 4EA8           jsr     $4ea8.w
01E32A: 0C41 0040           cmpi.w  #$40, D1
01E32E: 6408                bcc     $1e338
01E330: 4216                clr.b   (A6)
01E332: 426A 0004           clr.w   ($4,A2)
01E336: 600C                bra     $1e344
01E338: 322A 0040           move.w  ($40,A2), D1
01E33C: 4EBA 510A           jsr     ($510a,PC) ; ($23448)
01E340: 1CBC 0001           move.b  #$1, (A6)
01E344: 102E 0001           move.b  ($1,A6), D0
01E348: 9016                sub.b   (A6), D0
01E34A: 670A                beq     $1e356
01E34C: 357C FFFF 0058      move.w  #$ffff, ($58,A2)
01E352: 426A 005A           clr.w   ($5a,A2)
01E356: 1D56 0001           move.b  (A6), ($1,A6)
01E35A: 257C 0001 E1A0 00DE move.l  #$1e1a0, ($de,A2)
01E362: 4E75                rts
01E364: 0892 0005           bclr    #$5, (A2)
01E368: 0892 0007           bclr    #$7, (A2)
01E36C: 0C2E 0002 0003      cmpi.b  #$2, ($3,A6)
01E372: 6700 08F2           beq     $1ec66
01E376: 357C FFFF 0058      move.w  #$ffff, ($58,A2)
01E37C: 426A 005A           clr.w   ($5a,A2)
01E380: 422E 0002           clr.b   ($2,A6)
01E384: 4A2E 0002           tst.b   ($2,A6)
01E388: 672C                beq     $1e3b6
01E38A: 4A6D FC48           tst.w   (-$3b8,A5)
01E38E: 660A                bne     $1e39a
01E390: 257C 0002 1894 00E6 move.l  #$21894, ($e6,A2)
01E398: 601A                bra     $1e3b4
01E39A: 0C6D 0001 FC48      cmpi.w  #$1, (-$3b8,A5)
01E3A0: 660A                bne     $1e3ac
01E3A2: 257C 0002 189C 00E6 move.l  #$2189c, ($e6,A2)
01E3AA: 6008                bra     $1e3b4
01E3AC: 257C 0002 18A4 00E6 move.l  #$218a4, ($e6,A2)
01E3B4: 602A                bra     $1e3e0
01E3B6: 4A6D FC48           tst.w   (-$3b8,A5)
01E3BA: 660A                bne     $1e3c6
01E3BC: 257C 0002 1930 00E6 move.l  #$21930, ($e6,A2)
01E3C4: 601A                bra     $1e3e0
01E3C6: 0C6D 0001 FC48      cmpi.w  #$1, (-$3b8,A5)
01E3CC: 660A                bne     $1e3d8
01E3CE: 257C 0002 195C 00E6 move.l  #$2195c, ($e6,A2)
01E3D6: 6008                bra     $1e3e0
01E3D8: 257C 0002 1988 00E6 move.l  #$21988, ($e6,A2)
01E3E0: 4EBA 4500           jsr     ($4500,PC) ; ($228e2)
01E3E4: 4EBA 2FC4           jsr     ($2fc4,PC) ; ($213aa)
01E3E8: 6A0C                bpl     $1e3f6
01E3EA: 4EB9 0002 B22A      jsr     $2b22a.l
01E3F0: 1B7C 00FF 015D      move.b  #$ff, ($15d,A5)
01E3F6: 4A2E 0035           tst.b   ($35,A6)
01E3FA: 6710                beq     $1e40c
01E3FC: 357C 0007 00E2      move.w  #$7, ($e2,A2)
01E402: 257C 0001 E40C 00DE move.l  #$1e40c, ($de,A2)
01E40A: 4E75                rts
01E40C: 082D 0007 3B48      btst    #$7, ($3b48,A5)
01E412: 6616                bne     $1e42a
01E414: 4A6D 3B6A           tst.w   ($3b6a,A5)
01E418: 6610                bne     $1e42a
01E41A: 357C 0001 00E2      move.w  #$1, ($e2,A2)
01E420: 257C 0001 E42A 00DE move.l  #$1e42a, ($de,A2)
01E428: 4E75                rts
01E42A: 082A 0006 0001      btst    #$6, ($1,A2)
01E430: 6776                beq     $1e4a8
01E432: 4A6D 0090           tst.w   ($90,A5)
01E436: 6754                beq     $1e48c
01E438: 357C FFFF 0058      move.w  #$ffff, ($58,A2)
01E43E: 426A 005A           clr.w   ($5a,A2)
01E442: 4A6D FC48           tst.w   (-$3b8,A5)
01E446: 660A                bne     $1e452
01E448: 257C 0002 18AC 00E6 move.l  #$218ac, ($e6,A2)
01E450: 601A                bra     $1e46c
01E452: 0C6D 0001 FC48      cmpi.w  #$1, (-$3b8,A5)
01E458: 660A                bne     $1e464
01E45A: 257C 0002 18BC 00E6 move.l  #$218bc, ($e6,A2)
01E462: 6008                bra     $1e46c
01E464: 257C 0002 18CC 00E6 move.l  #$218cc, ($e6,A2)
01E46C: 4EBA 4474           jsr     ($4474,PC) ; ($228e2)
01E470: 08AA 0006 0001      bclr    #$6, ($1,A2)
01E476: 08AD 0007 3B48      bclr    #$7, ($3b48,A5)
01E47C: 357C 0001 00E2      move.w  #$1, ($e2,A2)
01E482: 257C 0001 E48C 00DE move.l  #$1e48c, ($de,A2)
01E48A: 4E75                rts
01E48C: 3F3C 001F           move.w  #$1f, -(A7)
01E490: 4EB8 09E4           jsr     $9e4.w
01E494: 544F                addq.w  #2, A7
01E496: 303C 0005           move.w  #$5, D0
01E49A: 4EB8 5514           jsr     $5514.w
01E49E: 257C 0001 E520 00DE move.l  #$1e520, ($de,A2)
01E4A6: 4E75                rts
01E4A8: 082D 0007 3B48      btst    #$7, ($3b48,A5)
01E4AE: 6710                beq     $1e4c0
01E4B0: 357C 0001 00E2      move.w  #$1, ($e2,A2)
01E4B6: 257C 0001 E4C0 00DE move.l  #$1e4c0, ($de,A2)
01E4BE: 4E75                rts
01E4C0: 3D6A 0070 000A      move.w  ($70,A2), ($a,A6)
01E4C6: 4CAE 0003 0006      movem.w ($6,A6), D0-D1
01E4CC: 906A 0006           sub.w   ($6,A2), D0
01E4D0: 926A 0008           sub.w   ($8,A2), D1
01E4D4: 4EB8 4EA8           jsr     $4ea8.w
01E4D8: 0C41 0040           cmpi.w  #$40, D1
01E4DC: 6420                bcc     $1e4fe
01E4DE: 1D7C 0001 0002      move.b  #$1, ($2,A6)
01E4E4: 357C FFFF 0058      move.w  #$ffff, ($58,A2)
01E4EA: 426A 005A           clr.w   ($5a,A2)
01E4EE: 322A 0070           move.w  ($70,A2), D1
01E4F2: 0601 0010           addi.b  #$10, D1
01E4F6: EA49                lsr.w   #5, D1
01E4F8: 3541 00EC           move.w  D1, ($ec,A2)
01E4FC: 6018                bra     $1e516
01E4FE: 3540 005E           move.w  D0, ($5e,A2)
01E502: 3200                move.w  D0, D1
01E504: 0601 0010           addi.b  #$10, D1
01E508: EA49                lsr.w   #5, D1
01E50A: 3541 00EC           move.w  D1, ($ec,A2)
01E50E: 322A 0040           move.w  ($40,A2), D1
01E512: 4EBA 4F34           jsr     ($4f34,PC) ; ($23448)
01E516: 257C 0001 E384 00DE move.l  #$1e384, ($de,A2)
01E51E: 4E75                rts
01E520: 426A 0004           clr.w   ($4,A2)
01E524: 3F3C 006E           move.w  #$6e, -(A7)
01E528: 4EB8 1886           jsr     $1886.w
01E52C: 548F                addq.l  #2, A7
01E52E: 3D7C 001E 0012      move.w  #$1e, ($12,A6)
01E534: 357C FFFF 0058      move.w  #$ffff, ($58,A2)
01E53A: 426A 005A           clr.w   ($5a,A2)
01E53E: 4A6D FC48           tst.w   (-$3b8,A5)
01E542: 660A                bne     $1e54e
01E544: 257C 0002 1F24 00E6 move.l  #$21f24, ($e6,A2)
01E54C: 601A                bra     $1e568
01E54E: 0C6D 0001 FC48      cmpi.w  #$1, (-$3b8,A5)
01E554: 660A                bne     $1e560
01E556: 257C 0002 1F2C 00E6 move.l  #$21f2c, ($e6,A2)
01E55E: 6008                bra     $1e568
01E560: 257C 0002 1F2C 00E6 move.l  #$21f2c, ($e6,A2)
01E568: 4A6D FC48           tst.w   (-$3b8,A5)
01E56C: 660A                bne     $1e578
01E56E: 257C 0002 26F0 00F6 move.l  #$226f0, ($f6,A2)
01E576: 601A                bra     $1e592
01E578: 0C6D 0001 FC48      cmpi.w  #$1, (-$3b8,A5)
01E57E: 660A                bne     $1e58a
01E580: 257C 0002 26F0 00F6 move.l  #$226f0, ($f6,A2)
01E588: 6008                bra     $1e592
01E58A: 257C 0002 26F0 00F6 move.l  #$226f0, ($f6,A2)
01E592: 302D 3B68           move.w  ($3b68,A5), D0
01E596: 0600 0080           addi.b  #-$80, D0
01E59A: 3540 005E           move.w  D0, ($5e,A2)
01E59E: 3B40 3B68           move.w  D0, ($3b68,A5)
01E5A2: 0600 0010           addi.b  #$10, D0
01E5A6: EA48                lsr.w   #5, D0
01E5A8: 3540 00EC           move.w  D0, ($ec,A2)
01E5AC: 046E 0001 0012      subi.w  #$1, ($12,A6)
01E5B2: 6700 0042           beq     $1e5f6
01E5B6: 426D 3B6A           clr.w   ($3b6a,A5)
01E5BA: 3B6A 0006 3B4E      move.w  ($6,A2), ($3b4e,A5)
01E5C0: 3B6A 0008 3B50      move.w  ($8,A2), ($3b50,A5)
01E5C6: 302A 000A           move.w  ($a,A2), D0
01E5CA: 0640 0100           addi.w  #$100, D0
01E5CE: 3B40 3B52           move.w  D0, ($3b52,A5)
01E5D2: 0812 0000           btst    #$0, (A2)
01E5D6: 6704                beq     $1e5dc
01E5D8: 7000                moveq   #$0, D0
01E5DA: 6004                bra     $1e5e0
01E5DC: 303C 0080           move.w  #$80, D0
01E5E0: 4EBA 1496           jsr     ($1496,PC) ; ($1fa78)
01E5E4: 4EBA 4448           jsr     ($4448,PC) ; ($22a2e)
01E5E8: 4EBA 42F8           jsr     ($42f8,PC) ; ($228e2)
01E5EC: 257C 0001 E5AC 00DE move.l  #$1e5ac, ($de,A2)
01E5F4: 4E75                rts
01E5F6: 257C 0001 E60A 00DE move.l  #$1e60a, ($de,A2)
01E5FE: 4E75                rts
01E600: 3F3C 006E           move.w  #$6e, -(A7)
01E604: 4EB8 1886           jsr     $1886.w
01E608: 548F                addq.l  #2, A7
01E60A: 0C6D 0005 0090      cmpi.w  #$5, ($90,A5)
01E610: 6762                beq     $1e674
01E612: 4A6D 0090           tst.w   ($90,A5)
01E616: 6754                beq     $1e66c
01E618: 357C FFFF 0058      move.w  #$ffff, ($58,A2)
01E61E: 426A 005A           clr.w   ($5a,A2)
01E622: 4A6D FC48           tst.w   (-$3b8,A5)
01E626: 660A                bne     $1e632
01E628: 257C 0002 18AC 00E6 move.l  #$218ac, ($e6,A2)
01E630: 601A                bra     $1e64c
01E632: 0C6D 0001 FC48      cmpi.w  #$1, (-$3b8,A5)
01E638: 660A                bne     $1e644
01E63A: 257C 0002 18BC 00E6 move.l  #$218bc, ($e6,A2)
01E642: 6008                bra     $1e64c
01E644: 257C 0002 18CC 00E6 move.l  #$218cc, ($e6,A2)
01E64C: 4EBA 4294           jsr     ($4294,PC) ; ($228e2)
01E650: 08AA 0006 0001      bclr    #$6, ($1,A2)
01E656: 08AD 0007 3B48      bclr    #$7, ($3b48,A5)
01E65C: 357C 0001 00E2      move.w  #$1, ($e2,A2)
01E662: 257C 0001 E66C 00DE move.l  #$1e66c, ($de,A2)
01E66A: 4E75                rts
01E66C: 303C 0005           move.w  #$5, D0
01E670: 4EB8 5514           jsr     $5514.w
01E674: 422D 033B           clr.b   ($33b,A5)
01E678: 4EB9 0000 D438      jsr     $d438.l
01E67E: 3D7C 00F0 0014      move.w  #$f0, ($14,A6)
01E684: 08ED 0003 3B48      bset    #$3, ($3b48,A5)
01E68A: 426A 0004           clr.w   ($4,A2)
01E68E: 357C FFFF 0058      move.w  #$ffff, ($58,A2)
01E694: 426A 005A           clr.w   ($5a,A2)
01E698: 0812 0000           btst    #$0, (A2)
01E69C: 6708                beq     $1e6a6
01E69E: 357C 0000 005E      move.w  #$0, ($5e,A2)
01E6A4: 6006                bra     $1e6ac
01E6A6: 357C 0080 005E      move.w  #$80, ($5e,A2)
01E6AC: 3B6A 0006 3B4E      move.w  ($6,A2), ($3b4e,A5)
01E6B2: 3B6A 0008 3B50      move.w  ($8,A2), ($3b50,A5)
01E6B8: 3B7C 0100 3B52      move.w  #$100, ($3b52,A5)
01E6BE: 3B6A 005E 3B68      move.w  ($5e,A2), ($3b68,A5)
01E6C4: 3D7C 0014 0012      move.w  #$14, ($12,A6)
01E6CA: 422E 0034           clr.b   ($34,A6)
01E6CE: 4EBA 13C8           jsr     ($13c8,PC) ; ($1fa98)
01E6D2: 6B26                bmi     $1e6fa
01E6D4: 3B6A 005E 077A      move.w  ($5e,A2), ($77a,A5)
01E6DA: 026D 00FE 077A      andi.w  #$fe, ($77a,A5)
01E6E0: 3B6E 0014 0778      move.w  ($14,A6), ($778,A5)
01E6E6: 3B6A 0006 078E      move.w  ($6,A2), ($78e,A5)
01E6EC: 3B6A 0008 0790      move.w  ($8,A2), ($790,A5)
01E6F2: 4EB9 0001 08E4      jsr     $108e4.l
01E6F8: 6026                bra     $1e720
01E6FA: 0812 0000           btst    #$0, (A2)
01E6FE: 6708                beq     $1e708
01E700: 357C 0000 005E      move.w  #$0, ($5e,A2)
01E706: 6006                bra     $1e70e
01E708: 357C 0080 005E      move.w  #$80, ($5e,A2)
01E70E: 3D7C 003C 0014      move.w  #$3c, ($14,A6)
01E714: 302D 8114           move.w  (-$7eec,A5), D0
01E718: 0240 003F           andi.w  #$3f, D0
01E71C: D16E 0014           add.w   D0, ($14,A6)
01E720: 082D 0000 8115      btst    #$0, (-$7eeb,A5)
01E726: 6624                bne     $1e74c
01E728: 6000 0212           bra     $1e93c

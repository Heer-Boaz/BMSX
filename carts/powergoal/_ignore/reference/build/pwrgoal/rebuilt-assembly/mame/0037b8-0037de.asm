0037B8: 3F00                move.w  D0, -(A7)
0037BA: 0240 01FF           andi.w  #$1ff, D0
0037BE: 0241 01FF           andi.w  #$1ff, D1
0037C2: 48A7 C000           movem.w D0-D1, -(A7)
0037C6: 4EBA 0122           jsr     ($122,PC) ; ($38ea)
0037CA: 4C9F 0003           movem.w (A7)+, D0-D1
0037CE: EB48                lsl.w   #5, D0
0037D0: 41F0 01B0 0004 5EB2 lea     ($45eb2,D0.w), A0
0037D8: 0C40 2000           cmpi.w  #$2000, D0
0037DC: 6508                bcs     $37e6

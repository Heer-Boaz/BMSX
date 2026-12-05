; Projectiepoort en veld-/doelgrenzen
; C: logic/recovered_player.c :: powergoal_bound_field_player
; Contract: reconstructed; source SHA256: 3ad8d4fd31e1d7c9c836ffaf38e352a172d82acaac8829f13c055830bc10f740
; Program SHA256: 3e8f8cfb966374c0941b50931986ef3ab346eab99a86c07e055c1386a4e9ed2d
; Entries: 0x016f6e
; Gedeelde staart; aanroep4580 hoort bij de originele zichtbaarheidstest. De C-code behoudt diens benodigde berekeningen.
; Validation: build/pwrgoal/player-control/validation.json [historical attestation only; original execution not repeated]
;

; Code interval begins at 0x016f6e
016F6E: 48A7F080                 movem.w D0-D3/A0, -(A7)
016F72: 4CAA000C0006             movem.w ($6,A2), D2-D3
016F78: 4EB84580                 jsr     $4580.w
016F7C: 3202                     move.w  D2, D1
016F7E: 064100E0                 addi.w  #$e0, D1
016F82: 0C4101C0                 cmpi.w  #$1c0, D1
016F86: 640C                     bcc     $16f94
016F88: 3203                     move.w  D3, D1
016F8A: 06410080                 addi.w  #$80, D1
016F8E: 0C410180                 cmpi.w  #$180, D1
016F92: 6506                     bcs     $16f9a
016F94: 4C9F010F                 movem.w (A7)+, D0-D3/A0
016F98: 4E75                     rts
016F9A: 4C9F010F                 movem.w (A7)+, D0-D3/A0
016F9E: 48A7C000                 movem.w D0-D1, -(A7)
016FA2: 302A0006                 move.w  ($6,A2), D0
016FA6: 6A02                     bpl     $16faa
016FA8: 4440                     neg.w   D0
016FAA: 322A0008                 move.w  ($8,A2), D1
016FAE: 0C410100                 cmpi.w  #$100, D1
016FB2: 6C10                     bge     $16fc4
016FB4: 357C01000008             move.w  #$100, ($8,A2)
016FBA: 426A0004                 clr.w   ($4,A2)
016FBE: 4C9F0003                 movem.w (A7)+, D0-D1
016FC2: 4E75                     rts
016FC4: 0C411FC0                 cmpi.w  #$1fc0, D1
016FC8: 6F10                     ble     $16fda
016FCA: 357C1FC00008             move.w  #$1fc0, ($8,A2)
016FD0: 426A0004                 clr.w   ($4,A2)
016FD4: 4C9F0003                 movem.w (A7)+, D0-D1
016FD8: 4E75                     rts
016FDA: 0C410D00                 cmpi.w  #$d00, D1
016FDE: 6F0000A4                 ble     $17084
016FE2: 0C411300                 cmpi.w  #$1300, D1
016FE6: 6C000074                 bge     $1705c
016FEA: 0C401C04                 cmpi.w  #$1c04, D0
016FEE: 6D26                     blt     $17016
016FF0: 0C401CA0                 cmpi.w  #$1ca0, D0
016FF4: 6F3A                     ble     $17030
016FF6: 0C401D00                 cmpi.w  #$1d00, D0
016FFA: 6F20                     ble     $1701c
016FFC: 0C401D40                 cmpi.w  #$1d40, D0
017000: 6C14                     bge     $17016
017002: 303C1D40                 move.w  #$1d40, D0
017006: 4A6A0006                 tst.w   ($6,A2)
01700A: 6A02                     bpl     $1700e
01700C: 4440                     neg.w   D0
01700E: 35400006                 move.w  D0, ($6,A2)
017012: 426A0004                 clr.w   ($4,A2)
017016: 4C9F0003                 movem.w (A7)+, D0-D1
01701A: 4E75                     rts
01701C: 303C1CA0                 move.w  #$1ca0, D0
017020: 4A6A0006                 tst.w   ($6,A2)
017024: 6A02                     bpl     $17028
017026: 4440                     neg.w   D0
017028: 35400006                 move.w  D0, ($6,A2)
01702C: 426A0004                 clr.w   ($4,A2)
017030: 0C410D40                 cmpi.w  #$d40, D1
017034: 6C10                     bge     $17046
017036: 357C0D400008             move.w  #$d40, ($8,A2)
01703C: 426A0004                 clr.w   ($4,A2)
017040: 4C9F0003                 movem.w (A7)+, D0-D1
017044: 4E75                     rts
017046: 0C4112C0                 cmpi.w  #$12c0, D1
01704A: 6F0A                     ble     $17056
01704C: 357C12C00008             move.w  #$12c0, ($8,A2)
017052: 426A0004                 clr.w   ($4,A2)
017056: 4C9F0003                 movem.w (A7)+, D0-D1
01705A: 4E75                     rts
01705C: 0C401C04                 cmpi.w  #$1c04, D0
017060: 6D1C                     blt     $1707e
017062: 0C401D20                 cmpi.w  #$1d20, D0
017066: 6F06                     ble     $1706e
017068: 4C9F0003                 movem.w (A7)+, D0-D1
01706C: 4E75                     rts
01706E: 0C411340                 cmpi.w  #$1340, D1
017072: 6C0A                     bge     $1707e
017074: 357C13400008             move.w  #$1340, ($8,A2)
01707A: 426A0004                 clr.w   ($4,A2)
01707E: 4C9F0003                 movem.w (A7)+, D0-D1
017082: 4E75                     rts
017084: 0C401C04                 cmpi.w  #$1c04, D0
017088: 6D1C                     blt     $170a6
01708A: 0C401D20                 cmpi.w  #$1d20, D0
01708E: 6F06                     ble     $17096
017090: 4C9F0003                 movem.w (A7)+, D0-D1
017094: 4E75                     rts
017096: 0C410CC0                 cmpi.w  #$cc0, D1
01709A: 6F0A                     ble     $170a6
01709C: 357C0CC00008             move.w  #$cc0, ($8,A2)
0170A2: 426A0004                 clr.w   ($4,A2)
0170A6: 4C9F0003                 movem.w (A7)+, D0-D1
0170AA: 4E75                     rts

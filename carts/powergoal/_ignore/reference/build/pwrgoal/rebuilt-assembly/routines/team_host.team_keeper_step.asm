; Twee originele keepercontexten in de roster-volgorde
; C: preview/team_host.inc :: team_keeper_step
; Contract: host-adapter; source SHA256: bc02e24ac42077ff661c3d4987d534317f5f92ee0669575c161bc9c55f8085ba
; Program SHA256: 3e8f8cfb966374c0941b50931986ef3ab346eab99a86c07e055c1386a4e9ed2d
; Entries: 0x01be70
; De buitenste keeperloop projecteert vóór de keeperupdate en kopieert facing volgens de originele vlag. Beide oorspronkelijke 58-byte contexten 40a73c/40bf3c blijven afzonderlijk. 4730-sprite scaling wordt de vaste atlasweergave; keeperevents verzorgen baltaakstop/resume. De twee fullfield-helpers zijn uitsluitend hostpresentatie: dezelfde aanstaande keeperinterval loopt op tijdelijke volledige RAM, met alleen actor+4c/+4e op 0 voor een open clipvenster. Alleen de originele body graphic en het renderwoord worden gebruikt. Spel-RAM, timers, geluiden en continuations komen uitsluitend uit de echte interval. De keeperanimatie zelf blijft de apart gekoppelde originele 228e2/22996-code; dit voegt geen oorspronkelijke routine toe. Afweer2162e,30-tickrecoil, opstaan en state9 lopen door met hun echte callergrenzen. Het ground-shadowevent3d5/word0 gebruikt dezelfde pre-move wereldpositie als de body en blijft achter de body. Opstaan vraagt zelf geen schaduw. De M9-duikvangst1cc36 en opstaan met bal lopen door tot state13 en de oorspronkelijke vrijgave. Lichaam, baloverlay en grondschaduw hebben afzonderlijke presentatiekanalen. De host bewaart per laag het laatste body-/balbeeld; de core-events behouden alle oorspronkelijke renderrequests. Bij de overgang op672 blijven de vroegere grondschaduw en gecachte bodyhoogte30 in dezelfde interval bestaan, ondanks de actorhoogtereset. Vanaf673 verdwijnt de schaduw. Dit is atlaspresentatie en geen volledige F3-renderqueue-equivalentie. Sprongafweer1cfc6 loopt vanaf1913 door met selector21514, gewone213aa-contacttest en6f/89/6b. De maximale gemeten tekenhoogte is432 op1925/1926. De overgang naar1cd94 op1937 bewaart cachedheight69 en de eerder gevraagde schaduw;1938 gebruikt grondhoogte zonder schaduw. De balloop meldt dan uitbal/matchstate4; M11 voert de werkelijke cornerhervatting uit. De gehele keepergetup/state9-terugkeer en de alternatieve state1-eindtak zijn afzonderlijk tegen oorspronkelijke instructies en natuurlijke MAME-opnames bewezen. M11 executes approach1e364 from update1656: body draw before contact/move, target pose1700, M12 continues to real claim1713, catch1714..1742, draw-free RTS1743, held1744, release2020 and normal positioning2120. Complete approach/catch/held proof lives in keeper-approach validation and two original98-interval recordings. M13 keeps original state6 A3 independently across ownership changes, applies STOP/RESUME to the actual opponent task, queues its registered callback, and draws21380 on that opponent’s own world coordinates. Same-call bridge continues actual1daac/state10 external entries and never repeats the outer dispatch.
; Validation: build/pwrgoal/team-host/validation.json [historical attestation only; original execution not repeated]
;

; Code interval begins at 0x01be70
01BE70: 4CAA001C0006             movem.w ($6,A2), D2-D4
01BE76: 4EB845FA                 jsr     $45fa.w
01BE7A: 4EB84730                 jsr     $4730.w
01BE7E: 25400054                 move.l  D0, ($54,A2)
01BE82: 48AA001C004C             movem.w D2-D4, ($4c,A2)
01BE88: 35480052                 move.w  A0, ($52,A2)
01BE8C: 082D0006F7B5             btst    #$6, (-$84b,A5)
01BE92: 6606                     bne     $1be9a
01BE94: 356A005E005C             move.w  ($5e,A2), ($5c,A2)

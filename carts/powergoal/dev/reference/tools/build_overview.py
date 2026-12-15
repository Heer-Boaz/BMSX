#!/usr/bin/env python3
"""Build the offline project entry page from measured reconstruction outputs."""
import html
import json
from pathlib import Path

ROOT=Path(__file__).resolve().parents[1]

def read(name):
    return json.loads((ROOT/name).read_text(encoding='utf-8'))

def number(value):
    return f'{value:,}'.replace(',','.')

def main():
    suites=[
        ('Invoer','build/pwrgoal/logic/recovered-input-validation.json','cases_passed'),
        ('Beweging en bal','build/pwrgoal/gameplay/validation.json','total_cases_passed'),
        ('Vaste loopanimatie','build/pwrgoal/animations/original-instruction-validation.json','cases_passed'),
        ('Spelerbesturing','build/pwrgoal/player-control/validation.json','total_cases_passed'),
        ('Bezit, dribbelen en trap','build/pwrgoal/ball-control/validation.json','total_cases_passed'),
        ('Afstandsgebonden balrelease','build/pwrgoal/ball-launch/validation.json','total_cases_passed'),
        ('Integer-geometrie','build/pwrgoal/ball-control/geometry-validation.json','cases_passed'),
        ('Gewone loopanimatie','build/pwrgoal/walk-animations/original-instruction-validation.json','cases_passed'),
        ('Geluidscommando’s','build/pwrgoal/sound-commands/validation.json','total_original_routine_calls'),
        ('Snelle contacten en opvang','build/pwrgoal/contact/validation.json','total_cases_passed'),
        ('Veld, doel en score','build/pwrgoal/field/validation.json','total_cases_passed'),
        ('Keeperbeslissing en lage vangst','build/pwrgoal/keeper/validation.json','total_cases_passed'),
        ('Keeperafweer, opstaan en terugkeer','build/pwrgoal/keeper-deflect/validation.json','total_cases_passed'),
        ('Verdere keeperreactie: vangen, afweren en herstel','build/pwrgoal/keeper-reaction/validation.json','total_cases_passed'),
        ('Keepersprong, selectie en beide eindtakken','build/pwrgoal/keeper-jump/validation.json','total_cases_passed'),
        ('Hoge-balbenadering, opvang en echte held-overgang','build/pwrgoal/keeper-approach/validation.json','total_cases_passed'),
        ('Hoge-balacties, vrijgave en oorspronkelijke callerreturn','build/pwrgoal/high-ball/validation.json','total_cases_passed'),
        ('Doelpuntactors, formatie en scheidsrechter','build/pwrgoal/goal-actor/validation.json','total_cases_passed'),
        ('Resultaatpaneel, detailtaak en echte videowerkzaamheden','build/pwrgoal/goal-result/validation.json','total_cases_passed'),
        ('Cameravolger, projectie en camera-settle','build/pwrgoal/camera/validation.json','total_cases_passed'),
        ('Keeperstate5/state7, claim en echte volgende dispatch','build/pwrgoal/keeper-route/validation.json','cases'),
        ('Bewegende veldactie, levende registers en echte RTS/caller','build/pwrgoal/field-action/validation.json','total_cases_passed'),
        ('Frontgerichte staande/springende balacties','build/pwrgoal/front-ball/validation.json','total_cases_passed'),
        ('Scheidsrechtercontact, herstel en echte herregistratie','build/pwrgoal/official-contact/validation.json','total_cases_passed'),
        ('Keeperstate6, tegenstander en doelpuntstate10','build/pwrgoal/keeper-state6/validation.json','total_cases_passed'),
        ('Cornerregel, actor, aankondigingsmonitor en richtpunten','build/pwrgoal/restart/validation.json','total_cases'),
        ('Keeperbezit, uitworp, uittrap en herstel','build/pwrgoal/keeper/release-validation.json','total_cases_passed'),
        ('Keeperanimatie en baloverlay','build/pwrgoal/keeper-animations/original-instruction-validation.json','cases_passed'),
        ('Wedstrijdvervolg en aftrap','build/pwrgoal/match/validation.json','total_cases_passed'),
        ('Aankondigingen en cijfers','build/pwrgoal/announcement/validation.json','total_cases_passed'),
        ('Lijnfade','build/pwrgoal/presentation/original-instruction-validation.json','cases_passed'),
        ('Paletovergangen','build/pwrgoal/presentation/palette-instruction-validation.json','cases_passed'),
        ('Automatische spelerselectie','build/pwrgoal/selection/validation.json','total_cases_passed'),
        ('Veldspeler-AI en aanval','build/pwrgoal/ai/validation.json','total_cases_passed'),
        ('Staande luchtbalacties en oorspronkelijke callerterugkeer','build/pwrgoal/aerial/validation.json','total_cases_passed'),
        ('Grondduel, balvrijgave en oorspronkelijke callerterugkeer','build/pwrgoal/ground-action/validation.json','total_cases_passed'),
        ('Slachtofferreactie: vallen, liggen en opstaan','build/pwrgoal/player-reaction/validation.json','total_cases_passed'),
        ('Sprongduel en gekoppelde voorwaartse val','build/pwrgoal/contact-action/validation.json','total_cases_passed'),
        ('Formatie en verdedigende AI','build/pwrgoal/ai-support/validation.json','total_cases_passed'),
        ('AI-acties en passes','build/pwrgoal/ai-actions/validation.json','total_cases_passed'),
        ('AI- en contactanimatie','build/pwrgoal/ai-animations/original-instruction-validation.json','cases_passed'),
        ('Keepercaller voor hoge bal','build/pwrgoal/keeper/lofted-caller-validation.json','original_instruction_cases'),
        ('Projectie, frame/RNG, doelrelaties en grondduel-/reactiebeelden','build/pwrgoal/team-host/validation.json','original_instruction_cases'),
    ]
    rows=[(name,filename,read(filename)[key]) for name,filename,key in suites]
    total=sum(row[2] for row in rows)
    audit=read('build/pwrgoal/rom-audit.json')
    atlas=read('build/pwrgoal/walk-animations/atlases/atlases.json')
    keeper_atlas=read('build/pwrgoal/keeper-animations/atlases/atlases.json')
    match_atlas=read('build/pwrgoal/match-animations/atlases/atlases.json')
    keeper_release=read('build/pwrgoal/keeper-animations/release-runtime-validation/validation.json')
    host=read('build/pwrgoal/native-preview/validation.json')
    client=read('build/pwrgoal/native-preview/client-validation.json')
    assembly=read('build/pwrgoal/assembly/validation.json')
    ai_atlas=read('build/pwrgoal/ai-animations/atlases/atlases.json')
    player_reaction=read('build/pwrgoal/player-reaction/validation.json')
    keeper_reaction=read('build/pwrgoal/keeper-reaction/validation.json')
    contact_action=read('build/pwrgoal/contact-action/validation.json')
    keeper_jump=read('build/pwrgoal/keeper-jump/validation.json')
    modules=sorted(ROOT.glob('logic/recovered_*.c'))
    audio=read('build/pwrgoal/audio/audio-assets.json')
    sample=next(row for row in audio['waveforms'] if row['id']=='bank2-753d7-7fffd')
    stats=[(number(total),'vergelijkingen met originele instructies'),
           (number(len(modules)),'zelfstandige C-modules met teruggewonnen logica'),
           (str(audio['waveform_count']),'afzonderlijke PCM-bronvensters'),
           (f"{audit['verified']}/{audit['required']}",'ROM-bestanden geverifieerd')]
    cards=''.join(f'<div class="stat"><strong>{value}</strong><span>{label}</span></div>' for value,label in stats)
    table=''.join(f'<tr><td>{name}</td><td>{number(count)}</td><td><a href="{filename}">Rapport</a></td></tr>' for name,filename,count in rows)
    module_links=' · '.join(f'<a href="{path.relative_to(ROOT)}">{html.escape(path.stem.removeprefix("recovered_"))}</a>' for path in modules)
    page='''<!doctype html><html lang="nl"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1"><title>Power Goal · reconstructie</title>
<style>
:root{color-scheme:dark}*{box-sizing:border-box}body{margin:0;background:#10151d;color:#eef3f8;font:17px/1.65 system-ui,sans-serif}
main{max-width:1120px;margin:auto;padding:44px 24px 64px}h1{font-size:clamp(34px,6vw,62px);line-height:1.07;margin:16px 0 24px}h2{font-size:27px;margin:40px 0 16px}h3{margin-top:0;font-size:21px}p{max-width:80ch;color:#b9c9d9}.eyebrow{letter-spacing:.13em;text-transform:uppercase;color:#b8e369;font-size:13px;font-weight:700}
a{color:#a7d7ff}code,pre{font:14px/1.6 ui-monospace,monospace}code{background:#26313f;padding:2px 6px;border-radius:4px}pre{background:#080d14;border:1px solid #344452;border-radius:8px;padding:18px;overflow-x:auto}
.stats{display:grid;grid-template-columns:repeat(4,1fr);gap:12px;margin:30px 0}.stat{padding:18px;border:1px solid #344452;border-radius:12px;background:#1a2530}.stat strong{font-size:32px;display:block;color:#b8e369}.stat span{font-size:14px;color:#c0ccd6}.links{display:flex;flex-wrap:wrap;gap:12px;margin:24px 0}.button{display:inline-block;padding:11px 17px;border-radius:7px;background:#b8e369;color:#142309;font-weight:700;text-decoration:none}.button.secondary{background:#263c52;color:#d9ecff}
.cols{display:grid;grid-template-columns:1fr 1fr;gap:24px}.panel{background:#1a2530;border:1px solid #344452;border-radius:12px;padding:22px}.panel p:last-child{margin-bottom:0}.motion{display:flex;align-items:flex-end;justify-content:center;min-height:290px;gap:24px;background:radial-gradient(ellipse at bottom,#344827,#18241b);border-radius:8px;padding:16px}.motion img{height:256px;width:auto;image-rendering:pixelated;max-width:45%;object-fit:contain;object-position:bottom}.sequence{display:block;width:100%;height:230px;object-fit:contain;image-rendering:pixelated;background:#101b12;border-radius:8px}.caption{font-size:14px;color:#a6bbce}ul{padding-left:22px}li{margin:7px 0}audio{width:100%}.note{border-left:3px solid #d5ab56;padding:12px 18px;background:#26251f;color:#e5d7b8}.modules{overflow-wrap:anywhere}
table{border-collapse:collapse;width:100%;font-size:15px}th,td{text-align:left;padding:10px 12px;border-bottom:1px solid #344452;vertical-align:top}th{color:#b8e369}@media(max-width:720px){.stats{grid-template-columns:1fr 1fr}.cols{grid-template-columns:1fr}main{padding:24px 16px}.stat strong{font-size:26px}.motion img{height:220px}}
</style></head><body><main><div class="eyebrow">Power Goal / 1994 / privépilot / mijlpaal 15</div>
<h1>Originele assembly.<br>Werkende reconstructie.</h1>
<p>Bekijk de echte MC68020-instructies rechtstreeks naast de gereconstrueerde C-code. Nieuw in M16 zijn vier frontgerichte balacties <code>31810/31818/319ce/319d6</code> en de scheidsrechterreacties <code>71ea/738a</code>. Contact, poses, levende registers, geluiden, herregistratie en echte callerreturns blijven verbonden met opcodebytes, ROM-tabellen en uitvoeringsbewijs.</p>
<p class="note">Beide vorige grenzen zijn aangesloten. De scheidsrechter hervat na zijn spin, vlucht en herstel op update 4.552. De frontgerichte actie claimt op 5.103, schiet op 5.108 en hervat de aanvallende AI op 5.126. Later volgt ook de andere scheidsrechterreactie. De nieuwe grenzen zijn scorervariant <code>0x10296</code> na 5.526 complete neutrale updates en <code>0x10118</code> na 8.741 updates met rechts ingedrukt. Dit is een gedeeltelijke reconstructie.</p>
<div class="stats">@@CARDS@@</div>
<section class="panel"><h3>Verder in een nieuwe conversatie</h3><p>Upload de nieuwste complete ZIP. De compacte verpakking bevat <code>LEES-EERST.md</code> en <code>restore.py</code>; herstel daarmee eerst de volledige projectmap. Alle oorspronkelijke captures en geheugendumps blijven behouden. Laat de nieuwe conversatie daarna beginnen bij <a href="CONTINUE-HERE.md">CONTINUE-HERE.md</a>. Daar staan de opdracht, leesvolgorde en hervatstappen. <a href="docs/handoff.md">De overdracht</a> beschrijft de actuele status, bewijsgrenzen, afhankelijkheden en gerichte controles van gewijzigde onderdelen en het opnieuw maken van het pakket. <a href="docs/compact-transfer.md">De transportbeschrijving</a> legt het verliesvrije herstel uit. De oude chat is geen afhankelijkheid.</p></section>
<section class="panel"><h3>Assembly naast de C-code</h3>
<p><strong>@@ASM_RECORDS@@ routinekoppelingen</strong>, <strong>@@ASM_INS@@ unieke instructies</strong> en <strong>@@ASM_BYTES@@ opcodebytes</strong>, gecontroleerd tegen de aangeleverde ROM. Alle @@ASM_PUBLIC@@ publieke corefuncties zijn gekoppeld aan hun oorspronkelijke code of expliciet aangemerkt als hostadapter.</p>
<p>Zoek op gedrag, functienaam of adres. De viewer bevat broncode, datatabellen, gedeelde staarten, externe grenzen en bewijsrapporten. @@ASM_BLOCKS@@ handmatig gecontroleerde blokannotaties markeren de bijbehorende assembly en C-regels tegelijk. De viewer werkt volledig offline.</p>
<div class="links"><a class="button" href="build/pwrgoal/assembly/index.html">Open assembly ↔ C</a><a class="button secondary" href="build/pwrgoal/assembly/powergoal-recovered.asm">Alle listings.asm</a><a class="button secondary" href="build/pwrgoal/assembly/routine-map.csv">Routinekaart.csv</a></div>
<p><a href="docs/assembly-map.md">Leeswijzer, voorbeelden en bewijsgrenzen</a> · <a href="build/pwrgoal/assembly/catalog-audit.json">Onafhankelijke kaartcontrole</a></p></section>
<section class="panel"><h3>De gereedschappen opnieuw installeren</h3>
<p>Het project bevat een volledige installer voor Debian 13 op x86-64, ook Debian 13 onder WSL. Hij haalt vastgelegde versies van Python-pakketten, Node/canvas, MAME, Java en Ghidra uit hun officiële bronnen en controleert de downloads. De toolmap blijft buiten de projectboom. GitHub-CLI of een GitHub-account zijn niet nodig.</p>
<pre>bash scripts/install_requirements.sh --prefix ../powergoal-tools
. ../powergoal-tools/env.sh</pre>
<p><a href="docs/installation.md">Installatie, profielen en controles</a> · <a href="build/installation-validation.json">Werkelijk installatiebewijs</a> · <a href="reference/tools/requirements-tools.json">Vastgelegde downloads</a></p></section>
<section class="panel"><h3>De speelproef starten</h3>
<p>Pak het complete project uit. Voer vanuit de projectmap uit met Python 3.10+, <code>make</code> en een C11-compiler:</p>
<pre>python3 scripts/play_pilot.py --mode team</pre>
<p>Open daarna <a href="http://127.0.0.1:8765/">http://127.0.0.1:8765</a>. <strong>Aftrap met team-AI</strong> start met beide complete teams. De 1P-marker volgt de oorspronkelijke selectie. Pijltjes/WASD bewegen; spatie trapt; R begint de gekozen oefening opnieuw. In het keuzemenu blijven de vier afzonderlijke keeper-/schotoefeningen beschikbaar. De code draait lokaal, zonder originele CPU-instructies te emuleren.</p>
<p class="caption">De startmethode is gericht op Linux of Windows via WSL. Voor deze proef zijn MAME, Ghidra en Unicorn niet nodig. De overzichten hieronder werken ook zonder server.</p>
<p><a href="docs/native-preview.md">Werking en begrenzing</a> · <a href="README.md">Alle instructies</a> · <a href="build/pwrgoal/native-preview/validation.json">Hostintegratiecontrole</a></p></section>
<div class="links"><a class="button" href="build/pwrgoal/ai-animations/index.html">AI-, pass- en contactbeelden</a><a class="button secondary" href="build/pwrgoal/keeper-animations/index.html">Keeper en opvang</a><a class="button secondary" href="build/pwrgoal/match-animations/index.html">Aftrapbeelden</a><a class="button secondary" href="build/pwrgoal/walk-animations/index.html">Speleranimaties</a><a class="button secondary" href="build/pwrgoal/audio/index.html">Geluiden beluisteren</a></div>
<section class="panel"><h3>Frontgerichte balactie en scheidsrechterreacties</h3>
<p>De vier balacties hebben 8.156 instructiegevallen en drie onafhankelijke natuurlijke MAME-opnamen met samen 130 intervallen. De scheidsrechterkern heeft 6.742 gevallen en één complete natuurlijke reactie met 266 intervallen en 115 daadwerkelijke tekenqueuecalls. Echte yields, callbacks, levende registers en RTS-/gedeelde returns zijn afzonderlijk vergeleken.</p>
<p>64 frontbeelden in zes renderwoordvarianten en 238 officialbeelden voegen 622 oorspronkelijke atlasrecords toe. Bestaande 23.074 records en twaalf atlaspagina's zijn exact behouden. De galerijen tonen poses, richtingen, detailfamilies, ankers, grondschaduw en gepaarde beelden; de timing staat in de routine- en opnamebewijzen.</p>
<div class="links"><a class="button" href="build/pwrgoal/front-ball/gallery.html">Frontgerichte actiebeelden</a><a class="button secondary" href="build/pwrgoal/official-contact/gallery.html">Scheidsrechterreacties</a><a href="docs/front-ball.md">Balactie en assembly</a><a href="docs/official-contact.md">Scheidsrechter en assembly</a><a href="build/pwrgoal/m16-host/validation.json">Gerichte M16-hostchecks</a></div></section>
<h2>Beide teams volgen oorspronkelijke beslissingen</h2>
<p>Zonder toetsen volgen na de AI-pass op 296 een luchtbalpass op 389 en een schot op 443. De keeper vangt op 465, geeft de bal vrij op 762 en een veldspeler ontvangt op 851. Het eerste grondduel loopt van 954 tot de echte verdedigende return op 1007. Het tweede duel begint op 1577 en geeft de bal op 1579 kort vrij. Het slachtoffer valt vanaf 1580, landt op 1600, ligt vanaf 1613 en staat op vanaf 1631. De oorspronkelijke reset en AI-dispatch vinden beide op 1666 plaats. De aanvaller voltooit intussen zijn eigen grondduel op 1630. De keeper voert vanaf 1913 de nieuw aangesloten sprongafweer uit, met opstaan op 1937. Op 1938 meldt de oorspronkelijke veldlogica uitbal en wedstrijdstate 4. De echte cornerregel selecteert op 1939 de nemer. De actor begint op 1970, claimt de bal op 2047, wacht op de echte aankondiging en richt vanaf 2113. De trap begint op 2205, laat de bal los op 2234 en voltooit de echte reset plus AI op 2270. Daarna begint hoge-balactie <code>0x31f16</code> op2412: claim2424, schot2428, landing2445, herstel en echte RTS/AI2497. Na een volgend schot valt op 2535 de 0–1. De doelpuntcontroller registreert de oorspronkelijke callbacks; vanaf 2566 voeren twintig veldspeleractors hun doelpuntacties uit. De echte cameravolger laat de zichtbaarheidspoort op 2619 slagen; de oorspronkelijke RNG kiest de glijdende scorervariant ff04. Het resultaatpaneel wist zijn resultaatwoord op 3179, de camera-settle voltooit op 3271 en alle 21 vereiste aankomsten zijn op 3314 werkelijk gemeld. Zonder skip volgen signaal 3396, fluit 3417, aftrap 3459, balvrijgave 3474 en volledige reset 3498. M15 vervolgt vanaf keeperingang1d85e op3776: claim3792, gedeeld herstel3793, held3843, worpstart4105 en echte release4130 met sound5b. Na normale keeperterugkeer4209 begint official738a op4278: spin, vlucht met hoogte72, landing4335, herregistratie4546 en echte normale terugkeer4552. Goal5483 levert de0–2; de nieuwe scorergrens10296 volgt na5526 complete updates.</p>
<p>Met vastgehouden rechterinvoer volgen een pass op 427, luchtbalschot op 470 en keeperafweren op 481 en 572. Vanaf 642 duikt de keeper; op 656 vangt hij de bal. Vanaf 657 zijn body, baloverlay en grondschaduw tegelijk zichtbaar. Opstaan begint op 672; de packed held-overgang op 737 wordt op 738 uitgevoerd. Uittrap volgt op 1014, ontvangst door een veldspeler op 1103 en normale keeperuitvoering op 1114. Op 1193 begint sprongduel <code>0x32bd8</code>; de bal wisselt van eigenaar en de getroffen speler begint zijn voorwaartse val op 1194. De aanvaller hervat zijn AI op 1213, het slachtoffer op 1279. Keeperbenadering <code>0x1e364</code> begint nu op 1656 en bereikt de wachtpose op 1700. Hoge-balactie <code>0x31c52</code> begint1702. De keeper claimt1713 en tekent vanaf1714 zijn opvang; de veldspeler landt1735 en keert terug naar AI1788. De keeper retourneert tekenloos1743, begint vasthouden1744, trapt2020 uit en hervat normale positionering2120. De keeperstate6 wordt aangevraagd op 2359 en begint op 2360. Claim volgt op 2364, tegenstanderresume en callback op 2370, herstel op 2388 en vasthouden op 2438. De worp begint op 2502, laat de bal werkelijk los op 2527 en keert op 2616 terug naar normale positionering. M15 voert daarna veldactie <code>0x32722</code> uit bij actor <code>0x4130c8</code>: 74 teken-/yieldintervallen2755..2828 en echte RTS/AI2829. Deze native actie claimt of releaset de bal niet. Daarna begint frontactie31810 bij4132c8 op5089: claim5103, release5108 met sound69 en echte geneste AI5126. Official71ea loopt van7549 tot normale terugkeer7808, met piekhoogte462 en aparte grondschaduw. Goal8659 leidt naar scorer10118 na8741 complete updates. Dit zijn deterministische native scenario’s; onafhankelijke oorspronkelijke MAME-captures toetsen de routinecontracten.</p>
<p>De AI-atlas heeft @@AI_IDS@@ verschillende graphic-ID’s en @@AI_IMAGES@@ rendervarianten, inclusief tweelaagse contactbeelden, passvoorbereiding/-uitzwaai, staande luchtbalacties, grondduel-/herstelposes, beide valrichtingen, lig- en opstaanbeelden de letterlijke grond-/luchtbases van het sprongduel, de cornerloop-/trapbeelden, alle tien oorspronkelijke richtpuntbeelden, acht doelpuntprogramma’s en de scheidsrechter. De sequencecontrole koppelt de reactietiming en hoogte aan de natuurlijke MAME-opname. <a href="docs/team-host.md">Hostvolgorde en grenzen</a> · <a href="build/pwrgoal/team-host/validation.json">Tijdlijnen, reken- en beeldkeuzebewijs</a> · <a href="docs/selection.md">Originele selectie</a></p>
<h2>Nieuw: de automatische doelpuntketen</h2>
<div class="cols"><section class="panel"><h3>Vanzelf verder na een doelpunt</h3><img class="sequence" src="build/pwrgoal/native-preview/client-images/canvas-team-goal-auto_whistle.png" alt="Oorspronkelijk scheidsrechtersignaal in de automatische doelpuntketen"><p>De echte taken laten het resultaatpaneel sluiten, de camera tot rust komen en alle 21 actors positie innemen. Daarna volgen scheidsrechtersignaal 3.396, fluit 3.417, aftrap 3.459, balvrijgave 3.474 en reset 3.498. De score blijft 0–1. De oorspronkelijke knop om de viering over te slaan blijft afzonderlijk gecontroleerd.</p></section><section class="panel"><h3>Glijviering met de oorspronkelijke callbacks</h3><img class="sequence" src="build/pwrgoal/native-preview/client-images/canvas-team-goal-slide.png" alt="Native glijdende scorer uit variant ff04"><p>29.195 instructievergelijkingen controleren de doelpuntactors, formatie en scheidsrechter. De nieuwe variant <code>ff04</code> bewaart de levende A4-callback, 321 glijbeelden en 15 finale beelden; alle acht richtingketens bereiken de echte reset. De 593 natuurlijke scorerintervallen blijven bewijs voor variant <code>f7a0</code>. De nieuwe glijvariant heeft originele-instructie- en native integratiebewijs.</p></section></div>
<p>De camera heeft 12.624 instructievergelijkingen en 823 opeenvolgende natuurlijke MAME-frames; beide resultaattaken hebben 3.385 vergelijkingen en 378 natuurlijke intervallen. De native bridge voert de gevraagde videowrites werkelijk uit en bewaart de yield-/callbackvolgorde. De complete F3-renderer en oorspronkelijke IRQ-queueplanner vallen buiten dit contract.</p>
<p><a href="docs/camera.md">Camera8/6/36 en assembly</a> · <a href="docs/goal-result.md">Resultaat2b/2c, callbacks en videowerk</a> · <a href="build/pwrgoal/ai-animations/goal-slide-gallery.html">Alle glijposes en richtingen</a></p>
<p><a href="docs/goal-actor.md">Doelpuntcode en assembly</a> · <a href="docs/goal-host.md">Hostcontract, levende registers en grenzen</a> · <a href="docs/goal-task-order.md">99.539 gebeurtenissen uit oorspronkelijke taakopnamen</a> · <a href="build/pwrgoal/ai-animations/goal-capture-gallery.html">Getimede natuurlijke scorerbeelden</a></p>
<h2>Behouden: keeperopvang met echte tegenstanderreactie</h2>
<div class="cols"><section class="panel"><h3>Claim, callback en herstel</h3><img class="sequence" src="build/pwrgoal/native-preview/client-images/canvas-team-state6-victim.png" alt="Keeperopvang en afzonderlijke vallende tegenstander"><p>De keeperclaim op update 2.364 stopt de werkelijke tegenstandertaak. De echte resume en callback volgen op 2.370; de speler doorloopt vallen, liggen en opstaan op zijn eigen positie. De levende A3-pointer, tekenvolgorde en afzonderlijke taakstatus blijven behouden.</p></section><section class="panel"><h3>Van opvang tot echte vrijgave</h3><img class="sequence" src="build/pwrgoal/native-preview/client-images/canvas-team-state6-release.png" alt="Keeper geeft de bal vrij op de oorspronkelijke worpupdate"><p>Na de packed overgang volgt de uitvoerbare herstelstate pas op de volgende dispatch. Vasthouden begint op 2.438, de worp op 2.502 en de werkelijke balvrijgave op 2.527. Op 2.616 is normale keeperpositionering hervat. 20.987 instructiegevallen en 723 natuurlijke MAME-intervallen controleren state6 en de doelpuntreactie state10.</p></section></div>
<p><a href="docs/keeper-state6.md">Keepercode, assembly en taakcontract</a> · <a href="build/pwrgoal/keeper-animations/state6-sequence-validation.json">Beeld- en sequencebewijs</a></p>
<h2>Eerder aangesloten: beide hoge-balacties tot hun echte return</h2>
<div class="cols"><section class="panel"><h3>Balclaim, schot en landing</h3><img class="sequence" src="build/pwrgoal/native-preview/client-images/canvas-team-high-side_release.png" alt="Hoge-balactie met schot en afzonderlijke grondschaduw"><p>De actie behoudt de originele16-bitimpuls, bodypose, schaalafhankelijke spritebasis en geluid69. Landing74 en de hersteltabellen leiden naar de echte RTS32f2e en aanvallende caller.</p></section><section class="panel"><h3>Speler en keeper lopen onafhankelijk</h3><img class="sequence" src="build/pwrgoal/native-preview/client-images/canvas-team-high-front_catch.png" alt="Keeper vangt terwijl veldspeler nog springt"><p>De keeper claimt de bal tijdens de andere hoge-balactie. De veldspeler rondt zijn sprong zonder eigen vrijgave af; de keeper doorloopt opvang, vasthouden en uittrap.</p></section></div>
<p><a href="docs/high-ball.md">Code, assembly en originele instructietests</a> · <a href="docs/high-ball-captures.md">Natuurlijke opnamen en scopes</a> · <a href="build/pwrgoal/ai-animations/high-ball-sequence-validation.json">Beeld-/tijdkoppeling</a></p>
<h2>Eerder aangesloten: corner en hoge-balopvang</h2>
<div class="cols"><section class="panel"><h3>De volledige cornerketen</h3>
<p><code>0x557c → 0xd160 → 0xd2a8</code> selecteert de echte cornerregel en nemer. Callback <code>0x168d6</code> brengt hem via action5 naar <code>0xe810</code>. Aanloop, bal neerleggen, aankondiging, richtpunten, trap en de echte reset <code>0x14ba8</code> lopen als oorspronkelijke C-contracten door.</p>
<p>De lange trapreeks heeft precies65 getekende updates; vrijgave is de30e. De eigenlijke aankondiging en richtworker sturen hun timers zelf. Eén volledige natuurlijke opname bevat301 actorintervallen, waarvan300 tekenupdates, en de aparte taakcapture bewaart3513 gebeurtenissen.</p>
<a href="build/pwrgoal/native-preview/client-images/canvas-team-corner-aim.png"><img class="sequence" src="build/pwrgoal/native-preview/client-images/canvas-team-corner-aim.png" alt="Native corner met oorspronkelijke richtpunten en spelerbeeld"></a>
<p><a href="docs/restart.md">Cornercontract en originele adressen</a> · <a href="build/pwrgoal/restart/validation.json">28.600 instructievergelijkingen</a></p>
</section><section class="panel"><h3>Benaderen, opvangen, vasthouden</h3>
<p><code>0x1e364</code> tekent vóór contact en beweging. De volledige normale route claimt de bal, stopt de baltaak, vangt op met29 overlay-/bodybeelden en keert vervolgens via een beeldvrije interval terug. De volgende keeperdispatch voert pas <code>0x1e60a</code> uit.</p>
<p>21.942 instructievergelijkingen en twee natuurlijke herhalingen van98 intervallen bewaren dit contract. In de native teamtijdlijn begint de benadering op 1656, volgt de vangst op 1713 en loopt de keeper via vasthouden en uittrap door tot normale positionering op 2120.</p>
<a href="build/pwrgoal/native-preview/client-images/canvas-team-keeper-approach-ready.png"><img class="sequence" src="build/pwrgoal/native-preview/client-images/canvas-team-keeper-approach-ready.png" alt="Native keeper in de oorspronkelijke hoge-balwachtpose"></a>
<p><a href="docs/keeper-approach.md">Keepercontract en originele adressen</a> · <a href="build/pwrgoal/keeper-approach/validation.json">Uitvoeringsbewijs</a></p>
</section></div>
<h2>Behouden: sprongduel en keepersprong</h2>
<div class="cols"><section class="panel"><h3>Twee gekoppelde spelersreacties</h3>
<p><code>0x32bd8</code> schrijft de oorspronkelijke slachtofferflags, plant callback <code>0xb8a</code>, vraagt geluid <code>0x6a</code> aan en neemt bij werkelijk bezit de bal over. Vier voorbereidingsbeelden, tien luchtbeelden en zes herstelbeelden gaan vooraf aan de echte <code>RTS32cd6</code>. D6/D7 en <code>ASR.W</code> bepalen de oorspronkelijke spronghoogte; landing en de eerste herstelpose delen één update.</p>
<p>Het slachtoffer voert <code>0x16ab2</code> uit: voorwaarts bewegen, vallen, liggen, opstaan en de echte reset naar <code>0x14ba8</code>. De callback onderbreekt uitsluitend die actor; de aanvaller blijft zijn eigen actie uitvoeren. @@CONTACT_CASES@@ instructievergelijkingen en @@CONTACT_INTERVALS@@ natuurlijke MAME-intervallen bewaren beide contracten en hun echte callerreturns.</p>
<a href="build/pwrgoal/native-preview/client-images/canvas-team-contact-airborne.png"><img class="sequence" src="build/pwrgoal/native-preview/client-images/canvas-team-contact-airborne.png" alt="Native proef: aanvaller en slachtoffer hebben gelijktijdig hun eigen luchtpose en grondschaduw"></a>
<p class="caption">Werkelijke native canvasuitvoer; de oorspronkelijke routinebeelden en tekenhoogtes zijn gekoppeld aan ROM en captures. Dit is geen oorspronkelijke F3-schermcapture.</p>
<p><a href="docs/contact-action.md">Sprongduel, slachtoffer en assembly</a> · <a href="build/pwrgoal/contact-action/validation.json">Volledig uitvoeringsbewijs</a></p></section>
<section class="panel"><h3>Een sprong met twee eindtakken</h3>
<p><code>0x1cfc6</code> kiest met <code>0x21514</code> een gewone of gerichte afweerreeks op basis van team, balhoekbyte, bestaand randomgetal en detailstand. De oorspronkelijke contacttest, afweer, beweging, hoogtewoorden, schaduw en geluiden volgen in hun vastgelegde volgorde. Bij het einde kiest de wedstrijdstate tussen onmiddellijk opstaan en een echte return vóór state 1.</p>
<p>@@JUMP_CASES@@ instructievergelijkingen en @@JUMP_INTERVALS@@ intervallen uit twee natuurlijke MAME-opnames bewijzen beide eindtakken. In de teamproef staan lichaam en schaduw op het hoogste punt afzonderlijk op hoogte 432 en 0. De eerste opstaanupdate behoudt de oorspronkelijke gecachte tekenhoogte; de volgende update ruimt de oude schaduw op.</p>
<a href="build/pwrgoal/native-preview/client-images/canvas-team-keeper-jump-peak.png"><img class="sequence" src="build/pwrgoal/native-preview/client-images/canvas-team-keeper-jump-peak.png" alt="Native proef: keeperlichaam op spronghoogte met afzonderlijke schaduw op de grond"></a>
<p class="caption">Native atlaspresentatie op update 1925. Het pakket bewaart daarnaast beide onafhankelijke oorspronkelijke uitvoeringsopnames.</p>
<p><a href="docs/keeper-jump.md">Sprongafweer, selector en eindtakken</a> · <a href="build/pwrgoal/keeper-jump/validation.json">Volledig uitvoeringsbewijs</a></p></section></div>
<h2>Vallen, opstaan en duikend vangen</h2>
<p>Slachtofferreactie <code>0x16b66</code> bewaart de originele callbackdispatch, achterwaartse beweging, voorwaardelijke balvrijgave en levende D4-hoogte. Na 33 valupdates volgen de bytegestuurde ligpauze en 35 opstaanupdates. Geluid <code>0x6d</code> hoort bij de oorspronkelijke landing; reset <code>0x14ba8</code> hervat de actor dezelfde update. @@REACTION_CASES@@ instructievergelijkingen en @@REACTION_INTERVALS@@ natuurlijke MAME-intervallen controleren dit contract. <a href="docs/player-reaction.md">Reactielogica en assemblykoppeling</a> · <a href="build/pwrgoal/ai-animations/sequence-validation.json">Pose-/hoogtebewijs uit de natuurlijke capture</a></p>
<p>Keeperreactie <code>0x1cc36</code> bewaart de oorspronkelijke vang- en afweertakken, contactrechthoek, hoogte, opstaan en overgang naar bestaande held-/uittraplogica. @@DIVE_CASES@@ instructievergelijkingen en @@DIVE_INTERVALS@@ intervallen uit drie natuurlijke MAME-opnames controleren de keten. In de volledige vangopname komt bezit op interval 14, opstaan op 31, de packed held-overgang op 96 en daadwerkelijke state 13 op 97. <a href="docs/keeper-reaction.md">Keeperduik en oorspronkelijke vervolggrenzen</a></p>
<p>Een afzonderlijk schaduwveld laat body, vastgehouden bal en grondschaduw tegelijk bestaan. Op de eerste opstaanupdate 672 gebruikt de body nog gecachte hoogte 30 terwijl de actorhoogte al nul is; op 673 verdwijnt de schaduw. De atlaspreview bewaart het laatste bodybeeld en de laatste baloverlay per actor. Alle oorspronkelijke drawrequests blijven in de C-events en het bewijs aanwezig; een volledige F3-renderqueue is nog niet uitgevoerd.</p>
<h2>Grondduel en keeperafweer</h2>
<p>De grondactie op <code>0x15b18</code> bewaart de oorspronkelijke tegenstanderkeuze, hitboxes, callbackvolgorde, balbezit en korte vrijgave. De zes hoofdposes duren 39 tekenupdates, gevolgd door 14 herstelupdates; de 54e aanroep keert terug zonder extra yield. De tekenpositie volgt de originele code: na beweging voor de hoofdactie, vóór beweging voor herstel. Een natuurlijke MAME-opname bewaart alle 54 intervallen naast 17.968 vergelijkingsgevallen. <a href="docs/ground-action.md">Grondduelcontract en bewijs</a></p>
<p>De keeperafketshulp op <code>0x2162e</code> bewaart onder meer de oorspronkelijke lage-bytehoekberekening, geluidsverzoeken en afkaatsing. Afhankelijk van de oorspronkelijke aanroeper begint herstel in dezelfde of de volgende update. Daarna volgen afweerbody <code>0x20800</code> met grondschaduw <code>0x3d5</code>, opstaan via <code>0x20ec8</code> zonder aparte schaduw en terugkeer naar normale positionering. De losse keeperproef bereikt deze stappen op 31, 61 en 92 zonder reset. De aanvullende capture omvat de afketshulp en 105 opeenvolgende herstelintervallen; 9.172 vergelijkingsgevallen controleren het nieuwe keepercontract. <a href="docs/keeper-deflect.md">Keeperafweercontract en bewijs</a></p>
<h2>Twee complete hervattingen binnen de proef</h2>
<div class="cols"><section class="panel"><h3>Na een redding</h3>
<p>De oorspronkelijke keepercontinuations voeren vasthouden of stuiten, de keuze tussen worp en trap, vrijgave, herstel en terugloop uit. De keeper stopt de balloop bij de vangst en hervat haar via de oorspronkelijke taakverzoeken. Beide vaste oefeningen keren terug naar gewone keeperpositionering.</p>
<img class="sequence" src="build/pwrgoal/keeper-animations/release-runtime-validation/captured-action/animation.png" alt="Volledige oorspronkelijke uitworp met zes bodyposes en gecontroleerde timing">
<p class="caption">Echte MAME-uitworp: @@RELEASE_UPDATES@@ tabelupdates, @@RELEASE_NODES@@ oorspronkelijke body-/balqueuenodes en @@RELEASE_PIXELS@@ zichtbare RGB-pixels exact vergeleken. De volledige oorspronkelijke spriteblokken zijn ook gecontroleerd; de schermvergelijking sluit een vooraf vastgelegde tekstoverlay uit.</p>
<p><a href="docs/keeper.md">Keeperbeslissing en volledige vrijgavecyclus</a> · <a href="docs/ball-launch.md">Oorspronkelijke afstandsgebonden worp en trap</a> · <a href="build/pwrgoal/keeper-animations/release-runtime-validation/captured-screen.png">Echte MAME-opname</a></p></section>
<section class="panel"><h3>Na een doelpunt</h3>
<p>De GOAL-aankondiging loopt tot de matchcontroller zijn skipcallback registreert. <strong>Verder naar aftrap</strong> vraagt die bestaande callback aan. De echte formatie- en ontvangerselectie plaatsen de spelers; aankondigingen, fades en wachttijden lopen door tot de aftrap.</p>
<p>De aftrap tekent 39 updates met de oorspronkelijke poses. Op update 16 komt de bal vrij; daarna volgt de spelersreset en gewone besturing. Een onafhankelijke MAME-opname controleert alle 40 intervallen, inclusief de resetovergang en het gedeelde geluidsgeheugen.</p>
<p class="note">In de afzonderlijke doelpuntoefening blijven vieringsverzoeken in de expliciete actorqueue tot de skiproute ze vervangt; de twee ontvangende spelers hebben neutrale invoer. De team-AI-oefening voert ook de doelpuntactors, cameravolg-/projectietaken, resultaatpresentatie, echte formatieaankomsten, officiële callback en de volledige tweede aftrap automatisch uit. De afzonderlijke doelpuntoefening behoudt haar beperktere scope.</p>
<p><a href="docs/match.md">Matchcontroller en aftrap</a> · <a href="docs/announcement.md">GOAL-, score- en KICK OFF-aankondigingen</a> · <a href="docs/presentation.md">Fades en paletovergangen</a></p></section></div>
<h2>Spelerbesturing en bal</h2>
<div class="cols"><section class="panel"><h3>Twee oorspronkelijke loopwegen</h3>
<div class="motion"><img src="build/pwrgoal/walk-animations/runtime-validation/captured-walk-sequence/animation.png" alt="Gewone loop met werkelijk vastgelegde versnelling"><img src="build/pwrgoal/animations/fielder-run-01660c-facing7/animation.png" alt="Eerdere vaste loopreeks"></div>
<p>Links: de gewone loop, met de werkelijke snelheidsafhankelijke fase. Rechts: de afzonderlijke vaste reeks van tien poses, elk twee updates. Hun verschillende timing blijft behouden.</p>
<p class="caption">Gewone loop: 29 echte updates en 16.772 zichtbare RGB-pixels exact vergeleken. Vaste loop: één volledige zichtbare cyclus van 20 updates. Andere richting-/familievarianten behouden hun eigen bewijsstatus.</p>
<p><a href="docs/walk-animation.md">Gewone loop, trap, omkeren en stilstand</a> · <a href="docs/animations.md">Vaste loop en keeperreeksen</a></p></section>
<section class="panel"><h3>Van invoer naar trap</h3><ul>
<li>Oorspronkelijke knopovergangen, richting, versnellen en afremmen.</li><li>Stilstand en twaalf updates omkeren bij de bijbehorende draai.</li><li>Balbezit, eigenaarsgeschiedenis en dribbelen.</li><li>Korte, middelzware en zware grondtrap met oorspronkelijke impuls.</li><li>Dertig updates uitzwaaien, dan terug naar de normale state.</li><li>Balzwaartekracht, curve, stuiteren, voorspellingen en snelle balcontacten.</li><li>Keeperpositionering, lage vangst, baloverlay en hervatting.</li><li>Doellijn, palen, lat, net, scoretoekenning en aftrap.</li><li>Geluidsverzoeken, nootslots, timers en oorspronkelijke commandobytes.</li></ul>
<p><a href="docs/player-control.md">Spelerbesturing</a> · <a href="docs/ball-control.md">Bezit en bal</a> · <a href="docs/sound-commands.md">Geluidsaansturing</a></p></section></div>
<h2>Keeper-, opvang- en aftrapbeelden</h2>
<p>De uitgebreide keeperatlas bevat @@KEEPER_IDS@@ verschillende graphic-ID’s in @@KEEPER_IMAGES@@ kleurvarianten: keeperbody, baloverlays, vasthouden, worp, trap, herstel, duikende vangst, afweer, opstaan en gewone veldspeleropvang. De @@KEEPER_FAMILIES@@ families bewaren de oorspronkelijke reeksadressen, duurtellers, richtingen en detailniveaus. Alle atlasuitsneden zijn gecontroleerd.</p>
<p><a href="build/pwrgoal/keeper-animations/index.html">Interactieve keeper-/opvangviewer</a> · <a href="build/pwrgoal/keeper-animations/atlases/atlases.json">Keeperatlasindex</a> · <a href="docs/keeper-animation.md">Reeks-, queue- en pixelbewijs</a></p>
<p>De aparte aftrapexport bevat @@KICKOFF_IDS@@ verschillende aftrapgraphic-ID’s en bewaart de kleur- en spiegelwoorden. Samen met de bestaande ondersteunende speler-/opvangbeelden voor de ontvangers bevat deze export @@MATCH_IMAGES@@ gerenderde varianten. Deze tellingen overlappen met andere exports en worden niet als unieke spelassets opgeteld.</p>
<p><a href="build/pwrgoal/match-animations/index.html">Aftrapviewer met originele timing</a> · <a href="build/pwrgoal/match-animations/atlases/atlases.json">Aftrapatlasindex</a> · <a href="docs/match-animation.md">Aftrapbeelden en selectie</a></p>
<p>Een afzonderlijke echte keeperluchtactie is over 29 updates en 13.144 zichtbare RGB-pixels vergeleken. Dat bewijst dat opgenomen animatiepad. De M9-duikbeslissing heeft afzonderlijk instructie- en natuurlijk MAME-bewijs; deze oudere pixelvergelijking bewijst geen volledige M9-scène.</p><h2>Andere assets die je kunt hergebruiken</h2>
<p>De gewone speleratlas bevat @@POSES@@ posevermeldingen en @@GRAPHICS@@ verschillende graphic-ID's voor lopen, trapvoorbereiding, uitzwaaien, omkeren en vier stilstandfamilies. De index bewaart uitsnedes, oorspronkelijke ankers, richting en detailniveau. De eerdere exports bevatten daarnaast 56 clips uit de vaste loop- en keeperreeksen.</p>
<p><a href="build/pwrgoal/walk-animations/atlases/atlases.json">Nieuwe atlasindex</a> · <a href="build/pwrgoal/frame-assets/index.html">Gekleurde samengestelde spriteblokken</a> · <a href="build/pwrgoal/assets/index.html">Alle ruwe tegels</a></p>
<p>De tegelbasis bevat 98.304 sprite-tegels en 16.384 achtergrondtegels. Alle 29.360.128 pixels zijn onafhankelijk gedecodeerd en vergeleken. Samengestelde beelden, getimede reeksen en hun selectiecode blijven afzonderlijk beschreven.</p>
<h2>Geluidsbronnen en aansturing</h2>
<p>166 PCM-bronvensters zijn geëxporteerd met bank, grenzen, pitch en loops. Alle 175 directe noot-ID's uit de commandotabel zijn gecontroleerd aan de oorspronkelijke audio-CPU aangeboden. De nieuwe C-producer ondersteunt alle 209 tabelrecords en bewaart de daadwerkelijke start-/stopvolgorde.</p>
<div class="panel"><h3>Een afzonderlijk bronvenster</h3><audio controls preload="none" src="build/pwrgoal/audio/@@SAMPLE@@"></audio><p class="caption">Originele PCM-woorden uit <code>bank2-753d7-7fffd</code>, op de expliciet vastgelegde afspeelpitch. Het bronvenster heeft nog geen aangenomen spelnaam.</p><p><a href="build/pwrgoal/audio/index.html">Alle bronnen en previews</a> · <a href="docs/audio.md">Audioformaat</a> · <a href="build/pwrgoal/sound-commands/event-map.json">Bewezen eventkoppelingen</a></p></div>
<p>De speelproef gebruikt losse previews bij de gevonden events. Muzieksequenties, audio-CPU-stemtoewijzing, envelopes, filtering en de complete mix zijn nog geen gereconstrueerde audio-engine.</p>
<h2>Controleerbare code</h2>
<p>@@MODULES@@ C-modules bevatten de teruggewonnen kern. De onderstaande @@SUITES@@ suites vergelijken hun beschreven contracten met de oorspronkelijke instructies. De module- en gevalaantallen zijn geen voltooiingspercentage van het spel.</p>
<table><thead><tr><th>Native onderdeel</th><th>Originele-instructiegevallen</th><th>Bewijs</th></tr></thead><tbody>@@TABLE@@</tbody></table>
<p>Deze @@TOTAL@@ gevallen controleren de beschreven contracten. Ze zijn geen voltooiingspercentage of bewijs van de volledige wedstrijdplanner. Afzonderlijke MAME-captures, zichtbare pixelcontroles en hostintegratietests staan naast deze suites; herhaalde tests worden niet dubbel geteld.</p>
<p>De hostintegratie doorloopt @@HOST_CASES@@ scenario’s met @@HOST_TICKS@@ updates en @@HOST_STATES@@ waargenomen states. De clientcontrole voert @@CLIENT_CHECKS@@ checks uit via de echte clientcode, @@API_REQUESTS@@ API-verzoeken, @@IMAGE_ASSETS@@ geladen PNG-assets en @@CANVAS_IMAGES@@ canvasbeelden. Deze controle gebruikt een DOM-harnas en echte canvas/PNG-bewerkingen; zij voert geen volledige browser-engine uit en controleert geen hoorbare audioweergave.</p>
<p><a href="build/pwrgoal/native-preview/validation.json">Hostintegratiebewijs</a> · <a href="build/pwrgoal/native-preview/client-validation.json">Client- en canvasbewijs</a> · <a href="build/pwrgoal/match/validation.json">Afzonderlijk match-, scheduler- en MAME-bewijs</a></p>
<details><summary>De @@MODULES@@ C-bronmodules</summary><p class="modules">@@MODULE_LINKS@@</p></details>
<p><a href="build/validation-summary.json">Samengevoegd validatieoverzicht</a> · <a href="docs/scenarios.md">Herhaalbare scenario's</a> · <a href="Makefile">Native build</a></p>
<h2>Verder naar het hele spel</h2><p>De volgende samenhangende uitbreiding zijn scorervarianten <code>0x10296</code> en <code>0x10118</code>, beide bij actor <code>0x412ec8</code>. De exacte native invoer staat in <code>captures/native-m16-boundaries/</code>, inclusief RAM en publiek uitgelezen taakcontext. De <a href="docs/next-scorer-context.md">werkbrief</a> bevat al 255 oorspronkelijke instructies, 820 geverifieerde opcodebytes en de letterlijke tabellen. Deze nieuwe bodies zijn nog niet in C vertaald.</p>
<p>Andere acties en regels, supershots, volledige camera-initialisatie/F3-beeldopbouw en de muziek-/audio-engine blijven open. M16 gebruikt gerichte routine-, integratie-, beeld- en bronhashcontroles. De noodzakelijke terugzetting van de verloren werkmap uit M15 is apart vastgelegd; een nieuwe volledige installatie en schone herstelproef van de eind-ZIP zijn niet herhaald. Alle eerdere testbronnen, dumps en receipts blijven behouden.</p>
<div class="links"><a href="RECONSTRUCTION.md">Gehele doel en criteria</a><a href="docs/next-steps.md">Concrete vervolgstappen</a><a href="build/pwrgoal/logic/ghidra/pwrgoal-ghidra.c">Ghidra-pseudocode</a></div>
<p class="caption">Uitgevoerd op de aangeleverde Power Goal 2.5O-ROM. Het pakket bevat broncode, exports, metingen en documentatie. Automatische pseudocode blijft ongeverifieerd. Externe analyseprogramma's worden afzonderlijk geïnstalleerd.</p>
</main></body></html>'''
    values={'CARDS':cards,'TABLE':table,'TOTAL':number(total),'POSES':number(atlas['pose_entries']),
            'GRAPHICS':number(atlas['distinct_graphic_ids']),'SAMPLE':html.escape(sample['pcm']),
            'MODULES':number(len(modules)),'MODULE_LINKS':module_links,'SUITES':number(len(suites)),
            'KEEPER_IDS':number(keeper_atlas['distinct_graphic_ids']),'KEEPER_IMAGES':number(keeper_atlas['rendered_images']),
            'KEEPER_FAMILIES':number(len(keeper_atlas['families'])),'KICKOFF_IDS':number(match_atlas['kickoff_distinct_graphic_ids']),
            'MATCH_IMAGES':number(match_atlas['rendered_images']),'RELEASE_UPDATES':number(keeper_release['state_updates_checked']),
            'RELEASE_PIXELS':number(keeper_release['exact_rgb_comparisons']),'RELEASE_NODES':number(keeper_release['original_queue_nodes_checked']),
            'HOST_CASES':number(host['passed_host_scenarios']),
            'HOST_TICKS':number(host['advanced_ticks']),'HOST_STATES':number(host['observed_states']),
            'CLIENT_CHECKS':number(len(client['checks'])),'API_REQUESTS':number(client['api_requests']),
            'IMAGE_ASSETS':number(len(client['image_assets_loaded'])),'CANVAS_IMAGES':number(len(client['images'])),
            'ASM_RECORDS':number(assembly['mapped_records']),'ASM_INS':number(assembly['unique_instructions']),
            'ASM_BYTES':number(assembly['unique_opcode_bytes']),'ASM_PUBLIC':number(assembly['mapped_public_functions']),
            'ASM_BLOCKS':number(assembly['reviewed_block_to_c_links']),
            'AI_IDS':number(ai_atlas['distinct_graphic_ids']),'AI_IMAGES':number(ai_atlas['rendered_images']),
            'REACTION_CASES':number(player_reaction['total_cases_passed']),
            'REACTION_INTERVALS':number(player_reaction['independent_mame']['intervals']),
            'DIVE_CASES':number(keeper_reaction['total_cases_passed']),
            'DIVE_INTERVALS':number(sum(row['intervals'] for row in keeper_reaction['independent_mame'])),
            'CONTACT_CASES':number(contact_action['total_cases_passed']),
            'CONTACT_INTERVALS':number(sum(row['intervals'] for row in contact_action['independent_mame'])),
            'JUMP_CASES':number(keeper_jump['total_cases_passed']),
            'JUMP_INTERVALS':number(sum(row['intervals'] for row in keeper_jump['independent_mame']))}
    for key,value in values.items():page=page.replace('@@'+key+'@@',value)
    (ROOT/'START-HIER.html').write_text(page,encoding='utf-8')
    print(f'Wrote START-HIER.html: {total} cases in {len(suites)} instruction suites, {len(modules)} C modules')

if __name__=='__main__':main()

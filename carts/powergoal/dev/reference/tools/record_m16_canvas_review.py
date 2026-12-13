#!/usr/bin/env python3
"""Record the completed M16 visual review; refuse a different client run.

The 24 new/changed scenes were inspected together in a labelled contact sheet.
This script packages those observations and retains earlier inspections only
after complete PNG identity, not merely a matching scene name.
"""
from pathlib import Path
import hashlib
import html
import json
import math
from PIL import Image, ImageDraw, ImageFont

ROOT = Path(__file__).resolve().parents[1]
OUT = ROOT / 'build/pwrgoal/native-preview'
OLD = ROOT / 'reference/reviews/native-m15'
CLIENT_SHA256 = '595260af4b900b33df221b912b36b971494e76fb7ab105ee80ab2aed42bdda13'
NOTES = {'team_goal_official_spin': 'De spelers en de scheidsrechter staan in een dichte groep links van het midden. De spinpose is gedeeltelijk overlapt. Het begin op4278 en sound80 zijn met de afzonderlijke host- en eventgegevens vastgesteld.', 'team_goal_official_air': 'De actiefiguur komt boven de nabijgelegen spelers uit, terwijl de groep verder beweegt. De zelfstandige grondschaduw en hoogte16 zijn afzonderlijk via de exacte clienttekenlog gecontroleerd.', 'team_goal_official_peak': 'De luchtpose blijft tussen andere spelers herkenbaar; de full-fieldpresentatie heeft een vaste camera. Het numerieke hoogteverschil72 en de grondschaduw0 komen uit de gekoppelde host/cropcontrole.', 'team_goal_official_landing': 'De scheidsrechter gebruikt een lage liggende pose in de spelersgroep. De onafhankelijke eerdere luchtschaduw is verwijderd; landing4335 en sound8e zijn events, geen uit de still afgeleide audio.', 'team_goal_official_getup': 'De groep bevindt zich verder links bij het strafschopgebied; de herstellende figuur is deels overlapt. De oorspronkelijke herstelbeeld-ID en het begin4515 zijn afzonderlijk gecontroleerd.', 'team_goal_official_reregister': 'Het herstelbeeld staat tussen bewegende spelers bij het linkerdoel. Callback70e0 is al geregistreerd terwijl de laatste zes oorspronkelijke tekenintervallen nog lopen; dat volgt uit statebewijs.', 'team_goal_official_return': 'De figuren staan rond het linker strafschopgebied; de scheidsrechter is terug in zijn gewone posefamilie. Dezelfde-update6fa8-terugkeer4552 is numeriek bewezen en niet uit dit stilstaande beeld afgeleid.', 'team_goal_second_goal': 'De Doelpunt-banner verschijnt boven het volledige veld, met spelers rond het linkerdoel. Dit is de werkelijk bereikte tweede goal met score0-2; het eenvoudige hostveld vervangt geen complete F3-scène.', 'team_goal_auto_boundary': 'De Actie in reconstructie-banner is zichtbaar. De actuele grens is scorervariant10296 bij412ec8 na5526 complete updates, zonder ontbrekend spritebericht.', 'front_begin': 'De nieuwe frontactie staat in de dichte groep vóór het linkerdoel. De oorspronkelijke body1813 en losse grondschaduw zijn via atlasuitsneden en exacte clientdrawcalls gecontroleerd.', 'front_claim': 'De bal staat bij de actie in de drukke linkergroep. Nabije sprites overlappen; de daadwerkelijke claim5103 komt uit de originele RAM-bezitwijziging en wordt niet uit visuele nabijheid aangenomen.', 'front_hold': 'De volgende frontpose is zichtbaar in dezelfde groep en houdt de bal hoger. Body181b, het oorspronkelijke anker en de vaste balpositie zijn afzonderlijk bewezen.', 'front_shot_pose': 'De voorbereidende schotpose verschijnt in de groep links. De extra pose1813→181b→1823 hoort bij de oorspronkelijke staande schotroute; exacte selectie en timing staan in de coreproof.', 'front_release': 'De speler behoudt de schotpose terwijl de bal van zijn vasthoudpositie vertrekt. De echte release5108, sound69 en snelheid65 zijn via state/events vastgesteld.', 'front_recovery': 'De actie gaat over in de laatste frontpose terwijl de overige spelers doorbewegen. Body182b en onafhankelijke grondschaduw hebben hun oorspronkelijke ankers behouden.', 'front_return': 'De spelersgroep staat nog bij het linkerdoel, met de actieacteur weer in een gewone AI-pose. De echte RTS en onmiddellijke geneste AI op5126 zijn afzonderlijk gecontroleerd.', 'official_impact': 'De nieuwe contactreactie staat bij de groep rechts van het midden. De scheidsrechter wordt van de grond geheven; body en grondschaduw hebben onafhankelijke hoogtegegevens.', 'official_impact_peak': 'De luchtfiguur komt duidelijk boven de groep rechts van het midden uit. Deze reactie bereikt wereldhoogte462; de schaduw blijft op de grond en wordt vóór de body getekend.', 'official_impact_land': 'De scheidsrechter ligt laag bij de middencirkel terwijl spelers rechts verder bewegen. De luchtschaduw is verwijderd en het landingsevent8e hoort bij7591.', 'official_impact_getup': 'Een liggende/herstellende scheidsrechterfiguur staat links van de bewegende rechtergroep. De oorspronkelijke herstelreeks begint op7771 volgens de gekoppelde stategegevens.', 'official_impact_register': 'De scheidsrechter richt zich op bij de middencirkel; de veldspelers lopen door. Herregistratie7802 gebeurt vóór de eindpose en is afzonderlijk via de callbackstate gecontroleerd.', 'official_impact_return': 'De scheidsrechter is terug in zijn gewone posefamilie, bij spelers rechts van het midden. De directe normale hervatting7808 is numeriek bewezen.', 'held_goal': 'De Doelpunt-banner verschijnt boven de drukke groep bij het linkerdoel. De input8-route bereikt nu een echte eerste goal op8659 met score0-1.', 'team_keeper_boundary': 'De Actie in reconstructie-banner markeert de huidige scorergrens10118 bij412ec8 na8741 complete updates. De historische scenenaam verwijst naar de keeperroute, maar de actuele stop is een scoreractie.'}


def sha(path):
    return hashlib.sha256(path.read_bytes()).hexdigest()


def main():
    client_path = OUT / 'client-validation.json'
    assert sha(client_path) == CLIENT_SHA256, 'Different client run requires a fresh visual review.'
    prior_path = OLD / 'canvas-review.json'
    prior_client_path = OLD / 'client-validation.json'
    client = json.loads(client_path.read_text())
    prior = json.loads(prior_path.read_text())
    prior_client = json.loads(prior_client_path.read_text())
    assert client['passed'] and prior['reviewed'] and prior_client['passed']
    assert sha(prior_client_path) == prior['client_validation_sha256']
    previous = {row['file']: row for row in prior['images']}
    new, retained = [], []
    for scene, item in client['images'].items():
        path = ROOT / item['file']
        digest = sha(path)
        assert digest == item['sha256']
        old = previous.get(item['file'])
        row = dict(scene=scene, file=item['file'], sha256=digest, visually_inspected=True)
        if old and old['sha256'] == digest:
            archived = OLD / 'client-images' / path.name
            assert sha(archived) == digest and old['visually_inspected']
            assert prior_client['images'][scene]['sha256'] == digest
            row.update(inspection_retained_by_sha256=True,
                       review_basis='Prior M15 review retained after full PNG SHA256 equality with its original receipt and archived bytes.',
                       retained_from_review=prior_path.relative_to(ROOT).as_posix(),
                       retained_from_review_sha256=sha(prior_path),
                       retained_image_file=archived.relative_to(ROOT).as_posix(),
                       observation=old['observation'])
            retained.append(row)
        else:
            assert scene in NOTES, scene
            row.update(inspection_retained_by_sha256=False,
                       review_basis='Direct visual inspection of this current scene in the labelled 24-scene M16 contact sheet; exact PNG/crop checks are separate.',
                       observation=NOTES[scene])
            new.append(row)
    assert len(new) == len(NOTES) == 24 and len(retained) == 116
    rows = new + retained
    html_parts = ['<!doctype html><html lang="nl"><meta charset="utf-8"><title>Power Goal M16 — native beeldreview</title>',
        '<style>body{font:16px system-ui;margin:2rem;background:#10251c;color:#edf5ed}a{color:#c6ed92}.grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(340px,1fr));gap:1rem}figure{margin:0;padding:1rem;border:1px solid #547461}img{width:100%;height:auto;image-rendering:pixelated}p{line-height:1.5}code{overflow-wrap:anywhere}</style>',
        '<h1>M16 — 140 native beelden</h1><p>24 nieuwe of gewijzigde scènes zijn visueel bekeken op het gelabelde contactblad. 116 eerdere inspecties zijn behouden na exacte volledige PNG-gelijkheid met de bewaarde M15-review. De originele spelberekeningen en spriteverzoeken draaien in een vereenvoudigde volledig-veldpresentatie.</p>',
        '<p><a href="client-validation.json">Clientbewijs</a> · <a href="canvas-review.json">Review en hashes</a> · <a href="validation.json">Native scenariovergelijking</a></p>']
    for title, group in [('Visueel bekeken in M16', new), ('Bytegelijk behouden uit de M15-review', retained)]:
        html_parts.append('<h2>' + title + '</h2><div class="grid">')
        for row in group:
            image_path = 'client-images/' + Path(row['file']).name
            html_parts.append('<figure><a href="' + image_path + '"><img loading="lazy" src="' + image_path + '" alt="' + html.escape(row['scene']) + '"></a><h3>' + html.escape(row['scene']) + '</h3><p>' + html.escape(row['observation']) + '</p><code>' + row['sha256'] + '</code></figure>')
        html_parts.append('</div>')
    html_parts.append('</html>')
    html_path = OUT / 'canvas-contact-sheet.html'
    html_path.write_text('\n'.join(html_parts) + '\n')
    font_path = '/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf'
    font = ImageFont.truetype(font_path, 12)
    small = ImageFont.truetype(font_path, 10)
    title_font = ImageFont.truetype(font_path, 20)
    cols, width, height, pad, head = 4, 300, 220, 14, 90
    sheet = Image.new('RGB', (cols * width + 2 * pad, math.ceil(len(rows) / cols) * height + head + pad), (12, 25, 23))
    draw = ImageDraw.Draw(sheet)
    draw.text((pad, 15), 'Power Goal M16 — 140 native snapshots', font=title_font, fill='#c6ed92')
    draw.text((pad, 45), '24 current scenes inspected in contact sheet / 116 retained by exact archived M15 PNG hash', font=font, fill='#e0ede5')
    draw.text((pad, 65), 'Full-field host presentation; no complete browser or MAME/F3 pixel-equivalence claim.', font=font, fill='#b1cabe')
    for index, row in enumerate(rows):
        x, y = pad + index % cols * width, head + index // cols * height
        with Image.open(ROOT / row['file']) as source:
            thumb = source.convert('RGB')
            thumb.thumbnail((width - 12, 167), Image.Resampling.NEAREST)
            sheet.paste(thumb, (x, y))
        draw.text((x, y + 171), row['scene'], font=small, fill='#edf5ed')
        draw.text((x, y + 187), 'M15 byte-identical' if row['inspection_retained_by_sha256'] else 'M16 contact-sheet review', font=small, fill='#a7d775')
        draw.text((x, y + 202), row['sha256'][:32], font=small, fill='#a3bcb1')
    png_path = OUT / 'canvas-contact-sheet.png'
    sheet.save(png_path)
    review = dict(reviewed=True, image_count=len(rows), images=rows,
        method='Direct visual inspection of all24 new/changed M16 scenes in a labelled contact sheet.116 earlier observations retained only after exact full PNG SHA256 equality with archived M15 review/client/image bytes.',
        new_direct_visual_inspections=len(new), prior_visual_inspections_retained_by_sha256=len(retained), all_current_image_hashes_verified=True,
        client_validation_file=client_path.relative_to(ROOT).as_posix(), client_validation_sha256=sha(client_path),
        previous_visual_review_file=prior_path.relative_to(ROOT).as_posix(), previous_visual_review_sha256=sha(prior_path),
        previous_client_validation_file=prior_client_path.relative_to(ROOT).as_posix(), previous_client_validation_sha256=sha(prior_client_path),
        contact_sheet_file=html_path.relative_to(ROOT).as_posix(), contact_sheet_sha256=sha(html_path),
        contact_sheet_png_file=png_path.relative_to(ROOT).as_posix(), contact_sheet_png_sha256=sha(png_path),
        client_run_counts=dict(checks=len(client['checks']), api_requests=client['api_requests'], png_assets=len(client['image_assets_loaded']), canvas_images=len(rows)),
        inspected_current_sheets={str(p.relative_to(ROOT)):sha(p) for p in (OUT/'m16-inspection-sheet-1.png',OUT/'m16-inspection-sheet-2.png')},
        review_script='tools/record_m16_canvas_review.py',review_script_sha256=sha(Path(__file__)),
        observations=list(NOTES.values()),
        limitations=['Contact-sheet inspection establishes visible composition for selected scenes, not all updates or every sprite pixel.',
            'The host uses a fixed full-field pitch, palette and banners. Original camera state is computed after the first goal but complete F3 layers, priorities, result panel and screen crop remain open.',
            'Nearby sprites overlap; exact IDs, anchors, shadow/body channels and timing are established separately by crop and original-instruction evidence.',
            'The real client JavaScript runs in a DOM harness and native canvas. Browser layout, pointer capture and audible playback were not tested.'])
    (OUT / 'canvas-review.json').write_text(json.dumps(review, indent=2, ensure_ascii=False) + '\n')
    print(json.dumps(dict(reviewed=True, images=len(rows), direct=len(new), retained=len(retained))))


if __name__ == '__main__':
    main()

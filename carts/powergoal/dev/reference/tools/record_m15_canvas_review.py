#!/usr/bin/env python3
"""Record the completed M15 visual review; refuse a different client run.

The 13 new/changed scenes were inspected together in a labelled contact sheet.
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
OLD = ROOT / 'reference/reviews/native-m14'
CLIENT_SHA256 = '0c4669278c7b3abd13c108094d5b1964a000244f9c1669d137b310286ae58643'
NOTES = {
    'team_goal_route_begin': 'De linkerkeeper nadert de bal bij een druk bezet strafschopgebied; de rechterkeeper behoudt zijn eigen pose. De exacte state5-ingang op3776 volgt uit het gekoppelde hostbewijs.',
    'team_goal_route_claim': 'Bij het linkerdoel strekt de keeper zich naar de bal. Nabije veldspelers overlappen. Balbezit en de uitgestelde volgende dispatch zijn numeriek bewezen; de kleine afbeelding alleen bepaalt dat niet.',
    'team_goal_route_recovery': 'De linkerkeeper gebruikt een horizontaal gebogen herstelbeeld, met de spelersgroep vlak voor hem. Body en baloverlay hebben onafhankelijke originele beeldverzoeken.',
    'team_goal_route_held': 'De linkerkeeper staat met de bal vast bij het doel; de veldspelers verplaatsen zich richting middenveld. De held-state begint op3843 volgens het hostbewijs.',
    'team_goal_route_release': 'De linkerkeeper is laag en voorwaarts gestrekt in de oorspronkelijke uitworppose. De daadwerkelijke release en sound0x5b horen bij update4130; geluid is vastgesteld via events, niet via het stille beeld.',
    'team_goal_route_normal': 'De linkerkeeper is weer in een actieve positioneringspose en de veldspelers bewegen rond het middenveld. De echte normale dispatch op4209 is afzonderlijk vergeleken.',
    'team_goal_auto_boundary': 'Het spel staat met een zichtbare Actie in reconstructie-banner bij een groep links van het midden. Het actuele stoppunt is official0x738a na4277 complete updates, geen voltooide wedstrijd.',
    'field_begin': 'Een wit/groene veldspeler strekt zich bijna horizontaal uit in de drukke groep bij het middenveld. De oorspronkelijke body100f en onafhankelijke grondschaduw zijn via de clienttekenlog gecontroleerd.',
    'field_moving': 'De wit/groene actiepose is vrijwel horizontaal tussen andere lopende spelers. Overlap maakt delen minder zichtbaar; de body1010 en ankers zijn via exacte atlasuitsneden gecontroleerd.',
    'field_deceleration': 'De wit/groene speler gebruikt een meer gebogen voorwaartse actiepose. De drie oorspronkelijke actieposes hebben afzonderlijke IDs; afremming en levende D6 komen uit het routine- en hostbewijs.',
    'field_recovery': 'De actie gaat over in de bestaande herstelbeelden, terwijl de bal en andere spelers onafhankelijk verder bewegen. Deze native32722-uitvoering claimt of releaset de bal niet.',
    'field_return': 'De acteurs staan dicht bij elkaar rond het middenveld wanneer de actie eindigt. De originele RTS en onmiddellijke hervatting van de juiste AI-caller op2829 zijn numeriek bewezen; deze still alleen toont geen callbackvolgorde.',
    'team_keeper_boundary': 'De latere input8-route eindigt met een Actie in reconstructie-banner en spelers bij het linkerdoel. Ondanks de historische scenenaam is de actuele grens veldspeler0x31810 na5088 complete updates.'
}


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
                       review_basis='Prior M14 review retained after full PNG SHA256 equality with its original receipt and archived bytes.',
                       retained_from_review=prior_path.relative_to(ROOT).as_posix(),
                       retained_from_review_sha256=sha(prior_path),
                       retained_image_file=archived.relative_to(ROOT).as_posix(),
                       observation=old['observation'])
            retained.append(row)
        else:
            assert scene in NOTES, scene
            row.update(inspection_retained_by_sha256=False,
                       review_basis='Direct visual inspection of this current scene in the labelled 13-scene M15 contact sheet; exact PNG/crop checks are separate.',
                       observation=NOTES[scene])
            new.append(row)
    assert len(new) == len(NOTES) == 13 and len(retained) == 105
    rows = new + retained
    html_parts = ['<!doctype html><html lang="nl"><meta charset="utf-8"><title>Power Goal M15 — native beeldreview</title>',
        '<style>body{font:16px system-ui;margin:2rem;background:#10251c;color:#edf5ed}a{color:#c6ed92}.grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(340px,1fr));gap:1rem}figure{margin:0;padding:1rem;border:1px solid #547461}img{width:100%;height:auto;image-rendering:pixelated}p{line-height:1.5}code{overflow-wrap:anywhere}</style>',
        '<h1>M15 — 118 native beelden</h1><p>13 nieuwe of gewijzigde scènes zijn visueel bekeken op het gelabelde contactblad. 105 eerdere inspecties zijn behouden na exacte volledige PNG-gelijkheid met de bewaarde M14-review. De originele spelberekeningen en spriteverzoeken draaien in een vereenvoudigde volledig-veldpresentatie.</p>',
        '<p><a href="client-validation.json">Clientbewijs</a> · <a href="canvas-review.json">Review en hashes</a> · <a href="validation.json">Native scenariovergelijking</a></p>']
    for title, group in [('Visueel bekeken in M15', new), ('Bytegelijk behouden uit de M14-review', retained)]:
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
    draw.text((pad, 15), 'Power Goal M15 — 118 native snapshots', font=title_font, fill='#c6ed92')
    draw.text((pad, 45), '13 current scenes inspected in contact sheet / 105 retained by exact archived M14 PNG hash', font=font, fill='#e0ede5')
    draw.text((pad, 65), 'Full-field host presentation; no complete browser or MAME/F3 pixel-equivalence claim.', font=font, fill='#b1cabe')
    for index, row in enumerate(rows):
        x, y = pad + index % cols * width, head + index // cols * height
        with Image.open(ROOT / row['file']) as source:
            thumb = source.convert('RGB')
            thumb.thumbnail((width - 12, 167), Image.Resampling.NEAREST)
            sheet.paste(thumb, (x, y))
        draw.text((x, y + 171), row['scene'], font=small, fill='#edf5ed')
        draw.text((x, y + 187), 'M14 byte-identical' if row['inspection_retained_by_sha256'] else 'M15 contact-sheet review', font=small, fill='#a7d775')
        draw.text((x, y + 202), row['sha256'][:32], font=small, fill='#a3bcb1')
    png_path = OUT / 'canvas-contact-sheet.png'
    sheet.save(png_path)
    review = dict(reviewed=True, image_count=len(rows), images=rows,
        method='Direct visual inspection of all13 new/changed M15 scenes in a labelled contact sheet.105 earlier observations retained only after exact full PNG SHA256 equality with archived M14 review/client/image bytes.',
        new_direct_visual_inspections=len(new), prior_visual_inspections_retained_by_sha256=len(retained), all_current_image_hashes_verified=True,
        client_validation_file=client_path.relative_to(ROOT).as_posix(), client_validation_sha256=sha(client_path),
        previous_visual_review_file=prior_path.relative_to(ROOT).as_posix(), previous_visual_review_sha256=sha(prior_path),
        previous_client_validation_file=prior_client_path.relative_to(ROOT).as_posix(), previous_client_validation_sha256=sha(prior_client_path),
        contact_sheet_file=html_path.relative_to(ROOT).as_posix(), contact_sheet_sha256=sha(html_path),
        contact_sheet_png_file=png_path.relative_to(ROOT).as_posix(), contact_sheet_png_sha256=sha(png_path),
        client_run_counts=dict(checks=len(client['checks']), api_requests=client['api_requests'], png_assets=len(client['image_assets_loaded']), canvas_images=len(rows)),
        observations=list(NOTES.values()),
        limitations=['Contact-sheet inspection establishes visible composition for selected scenes, not all updates or every sprite pixel.',
            'The host uses a fixed full-field pitch, palette and banners. Original camera state is computed after the first goal but complete F3 layers, priorities, result panel and screen crop remain open.',
            'Nearby sprites overlap; exact IDs, anchors, shadow/body channels and timing are established separately by crop and original-instruction evidence.',
            'The real client JavaScript runs in a DOM harness and native canvas. Browser layout, pointer capture and audible playback were not tested.'])
    (OUT / 'canvas-review.json').write_text(json.dumps(review, indent=2, ensure_ascii=False) + '\n')
    print(json.dumps(dict(reviewed=True, images=len(rows), direct=len(new), retained=len(retained))))


if __name__ == '__main__':
    main()

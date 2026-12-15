# Wedstrijdomroeper van 2026

Werk in WSL vanuit de root van BMSX. De scripts gebruiken `uv`, Python 3.11
en voor spraak een CUDA-GPU met bfloat16. Montage en FFmpeg hebben geen GPU
nodig. Er is geen draaiende game of Studio-server nodig.

```bash
T=carts/2026/dev/tools/omroeper
S="${XDG_DATA_HOME:-$HOME/.local/share}/bmsx/2026/omroeper"
uv run "$T/stem.py" maak 'ナイスプレー！' --taal ja --duur 1.2 --aantal 4
```

Open **luisteren.wav** in de afgedrukte map. De losse takes en het
`recept.json` blijven ernaast staan. Er wordt niets in de cart vervangen.
Voor een Nederlandstalige tekst met Japanse uitspraak: probeer de
Nederlandse spelling én de klank in katakana, bijvoorbeeld:

```bash
uv run "$T/stem.py" maak 'Naar Spanje!' 'ナール・スパンヤ！' --taal ja --duur 1.2
uv run "$T/stem.py" maak 'Naar Spanje!' --taal nl --aantal 3
```

Zonder `--duur` kiest het model de lengte. Met `--seed` krijg je een andere
trekking. Geef eventueel een **nieuwe** map op met `--uit "$S/mijn-actie"`.
Met `herhaal` kun je elk opgeslagen recept opnieuw draaien.

## Wat je moet bewaren

De scripts en recepten staan in Git. **Neem bij een verhuizing ook de lokale
map `$S` mee**; die wordt niet door Git, de rompacker of een build hersteld.

- `bron/omroeper.wav` is de stemreferentie voor nieuwe teksten. Het is één
  opname van vijf opeenvolgende omroepen, zonder muziek en publiek. De
  transcriptie en volgorde staan in `montage.py`. Dit bestand volstaat voor
  nieuwe opnames. Uit de bewaarde, geïsoleerde BMSX-opname `bron/veld.pcm`
  (stereo s16le, 48 kHz) kun je de referentie opnieuw maken met
  `uv run "$T/montage.py" bron "$S/bron/veld.pcm" "$S/herbouw"`.
  De knippunten gelden voor die opname, niet voor een willekeurige wedstrijd.
- `japans/take01.wav` is de **onbewerkte J2**. Bewaar deze ook bij een andere
  GPU of andere modelsoftware: een seed is geen garantie op identieke audio.
  `naar_spanje/take06.wav` is de eerdere Nederlandse keuze.
- `luisteren/` bevat de vergelijkingen en een wedstrijdopname. Deze zijn
  niet nodig voor generatie. Houd referentiemateriaal en audities lokaal.

De eerste uitvoering haalt de pakketten en de gewichten voor
[OmniVoice](https://github.com/k2-fsa/OmniVoice) op. Stem en tekst blijven
lokaal. De optionele controle haalt ook Whisper op. Na de eerste download
kun je offline werken met `HF_HUB_OFFLINE=1 uv run --offline ...`.

## J2 opnieuw maken

Een batch deelt de toevalsgenerator. Verwijder dus geen andere teksten uit
het recept als je dezelfde take zoekt. De luistervolgorde **J1, J2, J3, J4**
was **05, 01, 02, 06** uit de Japanse batch. De eerste is Nederlands gespeld.

```bash
uv run "$T/stem.py" herhaal "$T/japans.json"
uv run "$T/stem.py" herhaal "$T/nederlands.json"
uv run "$T/montage.py" vergelijk "$S/keuze.wav" "$S/bron/cue_04.wav" \
    "$S"/japans/take0{5,1,2,6}.wav "$S/bron/cue_05.wav"
```

De vergelijker plaatst stilte tussen de opnamen en verandert de niveaus
niet. Als extra controle kun je een Nederlandse transcriptie opvragen;
bij een accent beslist het oor, niet de spelling die Whisper teruggeeft.

```bash
uv run "$T/stem.py" controle "$S/japans/take01.wav"
```

### Van ruwe J2 naar cartasset

De bestaande omroepen zitten tussen −27,2 en −23,8 LUFS. Voor J2 volstaan
100 ms stilte van beide kanten af en één vaste versterking. Geen compressor,
stemmenmix of volumecorrectie tijdens het spelen. Dit is het hele recept:

```bash
ffmpeg -n -i "$S/japans/take01.wav" -af 'atrim=start=0.1:end=1.3,volume=5.5dB' \
    -map_metadata -1 -fflags +bitexact -c:a pcm_s16le "$S/nieuwe-j2.wav"
ffmpeg -nostats -i "$S/nieuwe-j2.wav" -af ebur128=peak=true -f null -
cmp "$S/nieuwe-j2.wav" carts/2026/res/sinterklaas/naar_spanje.wav
```

Resultaat: mono 24 kHz, 1,20 s, −24,9 LUFS en −11,7 dBFS piek. Kies voor een
andere take de uitsnede en versterking op gehoor en controleer deze met
FFmpeg. Pas na goedkeuring vervang je de WAV in `res/sinterklaas/`. Voor
deze scène zijn er 82 ticks (circa 1,39 s) tussen `spain_call` en spelhervatting.
De rompacker maakt BADP; de AEM speelt de asset zonder extra correctie.

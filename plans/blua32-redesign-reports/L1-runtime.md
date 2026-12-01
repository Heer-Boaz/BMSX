# L1 runtime/images — gepauzeerd, onvolledig componentcheckpoint

**Op 2026-12-01 op gebruikersinstructie gepauzeerd voor herontwerp.** Er volgt
geen productie-implementatie of verdere testuitvoering voordat de nieuwe
architectuurgrens is vastgesteld. Dit bewaarpunt is niet bouwbaar verklaard en
mag niet als geïntegreerde L1-oplevering worden gebruikt.

Dit is een bewaarpunt tijdens de volledige L1-migratie, geen geïntegreerde of
geaccepteerde oplevering. De productiebronnen, gastadmission, typed closure/cel-GC,
resident compiler en observatie moeten nog gezamenlijk worden afgerond.

## Huidig adrescontract

ROM-bytes bevatten uitsluitend ongekwalificeerde mapped ROM-adressen. Dezelfde
bytes worden in beide sockets rechtstreeks hergebruikt. De eerdere TS/C++
`relocateBlua32*TypeReferences`-owners en alle actuele callers zijn verwijderd.
Host mount, tooling-load en IDE-installatie scannen of kopiëren de ROM niet meer
om socketbits in metadata te wijzigen.

De bestaande CPU-constantmaterialisatie bindt TypeId- en SignatureId-constants
éénmaal aan de execution domain. CodeFunction gebruikt zijn bestaande binding;
een typed CallableHandle voegt daarna zijn lowbit toe. De hostdecoder ontvangt
expliciet een domain en bindt metadata-identiteiten binnen zijn bestaande
lees-/validatiegang. System-imports houden hun System-identiteit.

De gastmetadataowner moet zijn lokale geneste verwijzingen kwalificeren vanuit
zijn eigen descriptor/signature-adres; deze vervolgimplementatie is nog open.
Gewone veld- en arraytoegang behoudt directe payloadadressering. Er komt geen
busoverlay, muterende ROM-view of generieke dispatch per geheugenload.

## Implementeerde metadata

- Canonieke Signature32-contracten, expanded effecten en exacte named imports.
- Function48 schrijft/verifieert SignatureId, environment-TypeId en source-ID.
- Closure descriptor3 beschrijft uitsluitend captures vanaf payloadoffset8;
  het verborgen prototype/code-prefix behoort niet tot de gewone veldtabel.
- Cell descriptor4 bevat precies één typed veld. FixedArray7 bewaart lengte,
  elementtype en herhaalde inline edges. Callable root/edgekind16 is geen ValueTag.
- Alle lokale named signatures staan als ExportFunction-contract in het manifest,
  ook compilerprivate namen. Dat maakt immutable contractmetadata beschikbaar;
  source exports en uitvoeringsroots blijven hun afzonderlijke compilerregistry.
- Hosttype-/signaturebinding en behoud van live TypeId/SignatureId zijn exact.

De linker gebruikt de afgesproken, nog verder te integreren frontend-schema's.
Dit checkpoint claimt daarom geen groene volledige toolchainbuild/typecheck.

## Laatste, niet gevalideerde werkstand

Na het eerdere metadatabewaarpunt zijn de volgende partiële wijzigingen gemaakt:

- Een resident metadata-gate gebruikt de bestaande runtime-codeblokindex en
  de velden `metadata_offset` en `metadata_bytes`. De arena-allocatie bezit de
  metadata; een gewone Table-capture moet haar eigenaar sterk bereikbaar houden.
- `managed_object` heeft de nieuwe reserve/publicatievorm voor descriptor3 en
  descriptor4. Callable edge/rootkind16 decodeert de lowbit voor tracing en
  barriers. De nieuwe kernelowner `metadata_address` bindt lokale ROM-verwijzingen.
- De zes oude productieowners voor open registercellen, captureaccess en
  canonical closurebinding zijn verwijderd. De oude SVC-verzoeken, open-head
  van Thread en capturefrontier zijn verwijderd. Tracing en sweep zijn deels
  omgezet naar de gemeenschappelijke descriptorlayout.
- Een eerste `function_contract.accepts` gebruikt een tijdelijke managed
  Buffer met inline pairnodes: een werkqueue plus red-black visited-pairtree.
  Gelijke en volledig shallow signatures hebben een pad zonder allocatie.
  Deze bron is nog niet gecompileerd of uitgevoerd.
- Function48-observatie is deels omgezet naar immutable prototype-/environment-
  metadata. `stock_metadata` vraagt alleen de benodigde metadatawoorden; de
  overige debugger-/celreaders zijn nog niet overgezet.
- De voorlopige scalar-ISA-uitbreiding UDIV/UMOD/UTOF/FTOU/MULHU heeft enums,
  operand-/cyclusmetadata en geschreven TS/C++ interpreter-/JIT-paden. Deze
  uitbreiding is een **ontwerpvoorstel met ongeteste partiële implementatie**,
  geen geaccepteerde instructieset of gevalideerde uitvoeringsroute.

De bestaande brede bron-/testfixtures en verschillende readers verwijzen nog
naar het vervangen capturemodel. De guest-imageadmission bezit nog niet de
volledige nieuwe signature-/environmentvalidatie. Kernelbronannotaties zijn
onvolledig; de volgende frontendwijzigingen zijn nog niet samengevoegd. De
startup-symbolen vragen frontendstocks die nog in de sibling-worktree liggen.
ISA-fixtures en reserved-opcodetests zijn nog niet gewijzigd. Dit zijn open
integratiebreuken, geen ondersteunde alternatieve ABI of compatibiliteitsroutes.

## Eigenaarschap, beschikbaarheid en kosten die nog moeten worden vastgesteld

ROM-binding mag geen bytes dupliceren, assets lezen of een volledige imagewalk
introduceren. De huidige host-API's ontvangen echter nog complete
`Uint8Array`/span-media; de toolingdecoder controleert de hele image-extent en
houdt tekst-/rodata-subviews. Dat is geen streamingimplementatie. De reeds
geschreven ownerbinding voegt geen nieuwe volledige-ROM-dependency toe, maar
bewijst evenmin dat de huidige algemene laadarchitectuur voor nooit volledig
beschikbare cartridges geschikt is.

De signature-workspace is een nog te beoordelen ontwerp. De bedoelde kosten
zijn O(V) tijdelijke opslag en O((V+E) log V) werk voor het bereikbare paargraph,
met oude plus nieuwe array tijdens buffergroei. De bestaande allocator bepaalt
de uitputtingsgrens. Live actual-/expectedmetadata-eigenaars moeten over iedere
allocatie geroot blijven. Kosten, suspensiegrens en bron-effectmodel zijn nog
niet door uitvoering aangetoond.

De CPU blijft een RISC-machine met woord-, adres- en scalarbewerkingen. De
herontwerpaudit moet per bewerking bepalen wat de compiler rechtstreeks mag
verlagen en welk dynamisch protocol, algoritme of levensduurbeheer de runtime
bezit. Guestplaatsing op zichzelf is geen architectuurdoel. Ook de voorlopige
unsigned-instructies en bestaande softwarehelpers vallen onder deze audit.

## Uitgevoerde controles

Via de ongewijzigde npm-testwrapper, met de daadwerkelijke kernelcap van 8 GiB:

- 15 TS-proeven voor signature-/record-/arraymetadata zijn geslaagd, inclusief
  ongewijzigde ROM-bytes, aparte socketidentiteiten en exacte System-imports.
- 3 native metadata-pariteitsproeven zijn geslaagd voor records, arrays en Buffer,
  beide sockets, canonieke contractbytes en corrupte/misgebonden input.
- De eerste native poging kon niet starten omdat CMake ontbrak. CMake en Ninja
  zijn daarna normaal geïnstalleerd. De metadata-only native build gebruikt de
  bestaande CMake-optie `BMSX_ENABLE_GLES2=OFF`; er wordt geen rendererpariteit
  of volledige native runtimevalidatie geclaimd.

Deze 15 TS- en 3 native-proeven zijn uitgevoerd vóór de hierboven genoemde
partiële kernel-, observer- en ISA/JIT-wijzigingen. Er is na die wijzigingen
geen compilerbuild, typecheck, runtimeproef of testselectie uitgevoerd. De
testresultaten valideren uitsluitend de eerdere metadatawerkstand, niet dit
volledige gepauzeerde checkpoint.

Nog open: Function48 met echte frontendproducten, nieuwe signature/cel-native
fixtures, BIOS current-imageadmission, ownerrelative gasttracing, typed closures
plus cellen, debugger/snapshots/hot resume, residente compilerintegratie en de
gezamenlijke productie-/browser-/replay-/kostengates.

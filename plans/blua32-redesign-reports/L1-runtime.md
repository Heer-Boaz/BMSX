# L1 runtime/images — onvolledig componentcheckpoint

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

Nog open: Function48 met echte frontendproducten, nieuwe signature/cel-native
fixtures, BIOS current-imageadmission, ownerrelative gasttracing, typed closures
plus cellen, debugger/snapshots/hot resume, residente compilerintegratie en de
gezamenlijke productie-/browser-/replay-/kostengates.

# R2 BIOS component

Basis: `c1ee58626`, na R1 `a764ad10daa1904660784e01639d1b2cbd35d811`. Branch: `redesign/r2-bios`. Integratie-eigenaar: `/root`.

**Klaar voor integratie; geen zelfstandige R2-masterpublicatie.**

## Implementatie

- Eén `kernel/managed_object` reserve/publicatie-eigenaar vervangt `managed_record`. Records geven lengte 0; arrays gebruiken de immutable descriptorstride en lengte. Negatieve lengtes falen met INVALID_ARGUMENT; requests groter dan RAM falen met OOM vóór vermenigvuldiging, admission of publicatie. Zero-stride arrays van lege structs hebben een vaste 16-byte body en behouden hun i32-lengte.
- `gc_managed_trace` vervangt `gc_record_trace`: scalararrays kosten één objectbezoek; referencearrays hervatten met één flattened edgecursor over elementen en inline edges. Value-pairs tellen twee woorden. De bestaande black-before-scan en Changed/MarkAgain-barriers blijven eigenaar.
- Mark/admission/weak/dead-key/sweep-dispatches herkennen Array14. Sweep trekt de afgeronde header+payloadcharge eenmaal af.
- Guest descriptorvalidatie erkent kind2, exacte elementshape/stride/edges, canonieke namen, nullable arrayreferences en inline elementgraphs. Manifesten bevatten de element-TypeRef na de bestaande 24-byte header. Importclosure en hot-resumeretention omvatten elementmetadata.

## Validatie

De vier nieuwe arrayselecties slagen **124/124** op O0/O3. De vier bestaande recordselecties slagen **116/116** op dezelfde gecombineerde compiler/BIOS/imagekandidaat. De groepen zijn afzonderlijk geregistreerd; geen native-/browser-/productbenchmarkclaim wordt uit deze tests afgeleid.

- `managed_array_admission.test.ts`: validatie van scalar/reference/nullable/nested/Value/inline/zero-stride schemas en 29 concrete corrupte descriptor-/element-/manifestvormen, op O0/O3.
- `managed_array_import_admission.test.ts`: volledige public/private array→inline→recordclosure, 14 geldige/ongeldige gevallen in beide sockets, op O0/O3.
- `managed_array_gc.test.ts`: echte gewone-rootcollectie, charge/inventory/sweep en afzonderlijk gecontroleerde low-level bounded trace-/barriercondities. Een 4096-element scalararray kost één objectbezoek; een 1024-element referencearray met één bereikbare child kost 1026 werkeenheden over 1026 eenwoordquanta. Value-pairs overschrijden een eenwoordquantum uitsluitend met hun tweede woord. Writes naar eerder gescande slots behouden de frontiercursor, regrijzen eenmaal via Changed en bereiken de nieuwe child bij de herbezoeking. MarkAgain markeert rechtstreeks. De objectbezoekcharge blijft zichtbaar; dit zijn werkcredits, geen guestcycli.
- `managed_array_root_lifetimes.test.ts`: mutable capture, coroutine-suspension, protected exceptionpayload, nested allocatie met collecties tussen literal-RHS'en, weak arraykeys, referencevervanging en nil, nested-arrayresultaten, boxed length/type/stringification, zero-length en maximale i32-lengte voor een zero-stride empty struct.
- Regressies: de bestaande record admission, importadmission, GC en gewone rootlifetimes behouden alle assertions op de gezamenlijke `managed_object`/`gc_managed_trace`-eigenaars.

De logbestanden en exacte commands/sourcehashes staan in [bios-validation.json](R2/validation/bios-validation.json), [bios-arrays.log](R2/validation/bios-arrays.log) en [bios-record-regression.log](R2/validation/bios-record-regression.log). De ongewijzigde npm-runner verifieerde de werkelijke 8-GiB-cgroupcap; de standaard unprivileged mount/cgroup-namespace maakte die alleen zichtbaar.

## Tijdens integratie gesloten fouten

De eerste volledige bronbuild vond de constructor/comparisonambiguïteit van `array < last`; de compiler-eigenaar heeft die grammatica gecorrigeerd met volledige typeargumentlookahead (`44b78859d`). De arraytracer had aanvankelijk een schaduwende lokale payloadnaam; `element_payload` is nu het expliciete elementadres. De primitive-nameleaf van de guestvalidator gebruikt immutable rodata bytes en een gewone static exportsymbol, zodat metadata-admission geen dynamische Stringoperatie vraagt. Array14 heeft ook een eigen spelling in de bestaande guest concat-owner.

## Grens

Compilerbounds, constructorpreflight/order/fill, native/browser/save/replay, debugger, echte runtime_bench-consumers en de prestatieacceptatie worden door de andere geregistreerde R2-eigenaars gezamenlijk gevalideerd. Deze component begint geen L1 en markeert R2 niet zelfstandig als geïntegreerd.

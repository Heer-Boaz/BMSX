# R2 BIOS component

Basis: `c1ee58626`, na R1 `a764ad10daa1904660784e01639d1b2cbd35d811`. Branch: `redesign/r2-bios`. Integratie-eigenaar: `/root`.

**Checkpoint: niet geïntegreerd.**

## Implementatie

- Eén `kernel/managed_object` reserve/publicatie-eigenaar vervangt `managed_record`. Records geven lengte 0; arrays gebruiken de immutable descriptorstride en lengte. Negatieve lengtes falen met INVALID_ARGUMENT; requests groter dan RAM falen met OOM vóór vermenigvuldiging, admission of publicatie. Zero-stride arrays van lege structs hebben een vaste 16-byte body en behouden hun i32-lengte.
- `gc_managed_trace` vervangt `gc_record_trace`: scalararrays kosten één objectbezoek; referencearrays hervatten met één flattened edgecursor over elementen en inline edges. Value-pairs tellen twee woorden. De bestaande black-before-scan en Changed/MarkAgain-barriers blijven eigenaar.
- Mark/admission/weak/dead-key/sweep-dispatches herkennen Array14. Sweep trekt de afgeronde header+payloadcharge eenmaal af.
- Guest descriptorvalidatie erkent kind2, exacte elementshape/stride/edges, canonieke namen, nullable arrayreferences en inline elementgraphs. Manifesten bevatten de element-TypeRef na de bestaande 24-byte header. Importclosure en hot-resumeretention omvatten elementmetadata.

## Open checkpointwerk

Gerichte array-GC/admissiontests zijn in voorbereiding. Volledige bronexecutie wacht op de compiler- en imagecomponenten, die afzonderlijk dezelfde bevroren contracten implementeren. Deze checkpointclaim omvat nog geen geslaagde gates.

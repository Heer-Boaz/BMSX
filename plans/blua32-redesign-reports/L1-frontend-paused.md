# L1 frontendcheckpoint — gepauzeerd, onvolledig

Status: **implementatie gepauzeerd op expliciet verzoek van de gebruiker**.
Dit checkpoint bewaart werk; het is geen oplevering en geen acceptatie van het
eerdere L1-ontwerp. Het herontwerp moet eerst de taal- en eigenaarschapskeuzes
opnieuw beoordelen. Geen implementatiepublicatie op `master` is geclaimd.

## Vastgelegde toestand

Werkbranch: `redesign/l1-frontend`. Basis van deze pauzecommit:
`4da303da9` (unsigned ISA-definities van de runtime-eigenaar).
De eerder vastgelegde frontendcomponenten zijn `c7ae1d8bb` (metadatainterfaces),
`cef1d6e31` (syntax) en `46e0a3477` (SourceTypes en contextconversiefeiten).
Runtimecheckpoint `89d8bbdae` is lokaal opgenomen als `92e2e48ac`.

De bewaarde, gedeeltelijke backendwijziging bevat:

- typed closurevelden en `Cell<T>`-opslag; `Proto.captures` en typed
  debuglocaties vervangen de oude `{inStack,index}`-metadata;
- verwijdering van de oude `ReadCapture`/`WriteCapture`-IR, registercapture-
  liveness, fysieke capturepinning en `close_scope`-lowering;
- typed Fn-handles met rootkind 16, codefuncties met lowbit 1, closurepayloads
  met typed captures en compiler-owned contextconversies;
- gedeeltelijke gewone call-, truthiness- en `and/or`-lowering. De gekozen
  selectorbranch past de contextconversie na de truthinesstest toe;
- aanvullende SourceTypes-regels voor receivers, trailing parameters die nil
  toelaten, concrete capture-effecten en nested callable-narrowing;
- directe selectie van UDIV, UMOD, UTOF, FTOU en MULHU en verwijdering van de
  gewone unsigned softwarehelpers uit de compilerstocklijst.

Dit is **niet geïntegreerd of uitvoerbaar bewezen**. Specifiek open bij de
pauze zijn onder meer: recursieve cellinitialisatie en loopcelllifetimes,
fixed tuple-lowering, source signature-inputfeiten in fysieke callallocatie,
volledige receiver/function-value-consumers, statische exportbeperkingen,
raw signedness/narrowing, shared IDE-signatureownership, transitive
type/signature imports en volledige metadata/debug/runtimeconsumers.
De laatste eigen unused cleanup is niet uitgevoerd. De directe `#string`
selectie was onderzocht maar is niet geïmplementeerd.

Deze opsomming is een inventaris van de onderbroken wijziging, geen opdracht
om het oude ontwerp alsnog af te maken. Het nieuwe ontwerp bepaalt welke
delen behouden, gewijzigd of verworpen worden.

## Uitgevoerde controles — uitsluitend historische claims

De testopdrachten liepen via de bestaande begrensde npm-runner met de in R2
gedocumenteerde cgroup-namespace-route. Er is geen limiet verhoogd en geen
runnercontrole overgeslagen.

| Controle | Toestand/resultaat |
| --- | --- |
| `npm test -- tests/toolchain/l1_syntax.test.ts` | 6/6 op de syntaxcomponent |
| `npm test -- tests/toolchain/l1_source_types.test.ts` | 9/9 vóór de latere gedeeltelijke backend- en receiverwijzigingen |
| Gerichte losse TypeScriptcontrole van SourceTypes | Exit 2; geen projectgroen geclaimd; concrete nieuwe fouten zijn vóór `46e0a3477` gecorrigeerd |
| `npm run test:exec -- node node_modules/typescript/bin/tsc --project toolchain/ts/lua/tsconfig.json --noEmit --pretty false` | Exit 2 tijdens captureverwijdering: eigen unused meldingen en oude captureconstantimports in `toolchain/ts/firmware/stock_closure.ts` |

Na de laatste genoemde TypeScriptcontrole zijn nog wijzigingen aan onder meer
selectoren, receivers en unsigned instructionselection gemaakt. **Die zijn
niet opnieuw typegecheckt of getest.** Geen backenduitvoering, volledige
build, native/browserpariteit, benchmark of integratieacceptatie is voor deze
pauzetoestand geclaimd. Na het pauzeverzoek zijn geen nieuwe fixes of tests
uitgevoerd.

## Vervolg

Alleen een read-only ontwerpaudit volgt op dit checkpoint. Die toetst
inferentie en annotations, statische/dynamische grenzen, tuples/varargs,
receivers, effecten, compiler-owned overgangen en RISC-instructionselection
aan feitelijke bronsemantiek en de expliciete gebruikersdoelen.

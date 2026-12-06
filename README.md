# WebSapl — Luie Functionele Programmeertaal & JMVM WebAssembly IDE

**WebSapl** is een complete browser-gebaseerde ontwikkel- en runtime-omgeving voor de luie functionele programmeertaal **Sapl** en de **JMVM** (Jansen's Minimal Virtual Machine) WebAssembly interpreter.

---

## Belangrijkste Functies

- 🚀 **100% Client-side Execution**: Zowel de JMVM interpreter als de Sapl compiler draaien volledig in de browser via WebAssembly (geen server/backend vereist voor het compileren/draaien zelf — `server.js` serveert alleen de statische bestanden).
- 💾 **Virtueel Bestandssysteem (VFS & IndexedDB)**: Volwaardige ondersteuning voor Sapl File I/O (`readFile`, `writeFile`, `openFile`, `readChar`, etc.) *vanuit draaiende Sapl-programma's*. Bestanden die zo'n programma zelf wegschrijft, blijven via IndexedDB bewaard tussen sessies.
- 🔤 **Sapl+ (`.spp`) preprocessing**: `.spp`-bestanden (een kleine Haskell/Clean-achtige uitbreiding — lambda's, guards, ZF-expressies, patroon-definities) worden bij het compileren automatisch naar gewone Sapl (`.cfp`) vertaald, zelf ook in de browser via WebAssembly.
- λ **`.lfp` preprocessing**: `.lfp`-bestanden (Sapl met als enige uitbreiding kale, onbeperkte lambda's — inclusief directe toepassing zoals zelftoepassing, wat Sapl+'s eigen lifter weigert) worden net zo automatisch naar gewone Sapl (`.cfp`) vertaald (`lamlift/lamlift.jmvm`, zie `lamlift/README.md`).
- ⏱️ **Realtime Profiler**: Direct inzicht in executietijd (ms), aantal instructies, functiecalls, heapallocaties (`creates`) en garbage collecties, na elke run.
- 📝 **Moderne Code Editor**: Syntax-highlighting voor Sapl (`.cfp`/`.spp`/`.lfp`), multi-tab beheer, auto-indentatie, tabulatie en foutmeldingen (via CodeMirror).
- ✏️ **Bewerken & opslaan**: bestanden rechtstreeks in de browser bewerken; "Opslaan" bewaart je wijziging in `localStorage` van je eigen browser (blijft dus lokaal, wordt niet teruggeschreven naar de repo).
- ⌨️ **Sapl+ REPL**: interactief expressies evalueren en eigen functies/ADT's
  definiëren, zonder ergens te compileren — zie hieronder.

---

## Hoe te gebruiken

WebSapl opent op een **beginpagina** (`index.html`) die kort uitlegt wat er
is en naar de onderdelen verwijst: deze Workbench (`ide.html`), de Sapl+
REPL, de Graphics Studio, de cursus, de self-interpreter, de
lambda-calculus-REPL en (voor auteurs) de Course Studio. Elke pagina heeft
linksboven een **← Start**-knop terug naar die beginpagina. Links van de
beginpagina kunnen meteen een bestand openen (`ide.html?file=<pad>`) of de
REPL (`ide.html#repl`).

In de Workbench:

1. **Bestandsverkenner (links)** — alle mappen staan bij het openen dicht; klik
   op een map om 'm uit te klappen, en op een bestand om het te openen. De
   originele bronbestanden (`.cfp`, `.spp`, `.lfp`) staan er altijd; alles wat je zelf
   kunt genereren door te compileren/preprocessen (`.jmvm`, tussenformaten)
   ontstaat pas zodra je daarop klikt — dat houdt de boom overzichtelijk.
2. **Compileren en draaien** — open een `.cfp`-, `.spp`- of `.lfp`-bestand en
   klik **Compileer** (alleen bouwen), **Compileer & Run** (bouwen en meteen
   uitvoeren) of **Run**. Een `.spp` (Sapl+) of `.lfp` wordt daarbij eerst
   automatisch naar gewone Sapl (`.cfp`) vertaald — met
   de frontend van Toolchain v2 (`engine/spp_frontend.jvb`) resp.
   `lamlift/lamlift.jmvm` — en meteen
   doorgecompileerd. Die tussenliggende `.cfp` zie je normaal niet; hij
   opent alleen als tabblad als je het tussenformaat **cfp** aanzet (zie
   stap 3), of als het compileren ervan mislukt (de compilerfout gaat dan
   over dat bestand, niet over je eigen broncode). Zie `lamlift/README.md`
   voor wat `.lfp` toevoegt aan kale Sapl en waarom het (in tegenstelling
   tot `.spp`) directe lambda-toepassing wél toestaat. **Typecheck**
   (Hindley-Milner, zie `typing/README.md`) is beschikbaar bij `.cfp` en
   `.spp`.
3. **Instellingen (rechts, standaard verborgen)** — open ze met de knop
   **Instellingen** bovenaan; de browser onthoudt of het paneel open of
   dicht staat. Hier kies je bij een `.cfp` de **Compiler Backend**
   (`core`, de compiler van Toolchain v2 in WebAssembly, ook voor Stage-4
   Retag-bestanden; of `modules`, zie
   hieronder), zet je **Strictness Analyse** aan/uit, en kies je welke
   **Tussenformaten (Stages)** je naast de uiteindelijke `.jmvm`-bytecode
   wilt zien: **retag** (wat strikt is, wat lui blijft, wat eruit getild
   is) en, bij `.spp`/`.lfp`, **cfp** (de voorverwerkte gewone Sapl: waar
   de syntactische suiker naartoe vertaald wordt). De tussenstadia van gen1
   (`parse` … `lift`) zijn sinds 6 december 2026 weg.
4. **Terminal & metrieken (onder)** — toont compiler- en programma-uitvoer,
   en na elke run de metrieken (`res`, tijd, instructies, calls, creates, gc).
   Programma's die stdin lezen kun je invoer sturen via de prompt-balk
   onderaan.

### Taallab (`taallab.html`)

Een eigen programmeertaal maken en meteen uitproberen (19 oktober 2026). Links
staat de taal: een gewoon Sapl+-bestand met een grammatica als data, een
vertaling naar de kerntaal en een waarde `naam = Lang ...` (het raamwerk van
`taalproto/`, zie de Engelse handleiding `docs/language_prototyping_guide.md`,
knop **📖 Handleiding**). Rechts staat een programma in die taal. **▶ Draaien**
(of Ctrl/Cmd+Enter) zet er `start = runLang naam (readFile ...)` onder,
compileert dat (frontend en compiler van Toolchain v2, ~1 s, alleen als de taal veranderd is)
en draait het programma via de hybride route van `sapl_naar_lc/`; een ander
programma draait dus meteen. Voorbeelden: tiny, calc, while en MiniML, met hun
programma's. Wijzigingen blijven in `localStorage` bewaard; **↺ Voorbeeld
herstellen** gooit ze weg. **⏹ Stop** breekt een programma af dat niet stopt
(de worker begint opnieuw).

Sinds 20 oktober 2026 zijn er twee routes (menu **Route**): **hybride** (zoals
hierboven), **JIT (via de compiler)**, waarbij de taal het programma uitschrijft als
Sapl+ (`taalproto/naar_sapl.spp`) en de compiler dat in de browser compileert
(20-30 ms, gecachet) en de VM het draait (tab **Uitgeschreven Sapl+**), en
**beide vergelijken**. De start van de taal leest de route uit een tweede
bestand, zodat de taal maar een keer compileert. De tab **REPL** laadt de taal
in de REPL in Sapl van de worker (`:lang`, `repl/README.md`) en voert regel
voor regel definities en expressies uit, met een sjabloon dat zegt hoe een
expressie een programma wordt (tiny: `fun main() = %;`).

De logica staat in `js/taallab_core.js`; toetsen: `node
websapl/tools/taallab_test.js` (de worker in Node) en `node
websapl/tools/taallab_browser_test.js` (de pagina in headless Chrome). De
kopieën van `taalproto/`, `sapl_naar_lc/` en de handleiding houdt
`tools/sync_from_repo.js` bij.

### Modulegewijs compileren (backend "modules")

Een client-side poort van `sapl_compiler/tools/build_modules.py` (zie
`docs/2026-09-13_modules_compileren_en_linken_gebruik.md`): compileert
het geopende bestand (de entry-module) apart tegen alleen de gegenereerde
defs/typedefs-signaturen van zijn afhankelijkheden, en linkt+snoeit dat
daarna samen tot één `.jmvm`, allemaal via herhaalde, verse WASM-VM-
instanties (`engine/worker.js`'s `buildModules()`) — geen los proces of
echt bestandssysteem nodig, exact dezelfde `createJMVMModule()`/VFS-truc
als het gewone compileren (allemaal met `engine/core.jvb`, die ook linkt).

Kies `modules` als Compiler Backend en vul een **manifestbestand** in —
een gewoon `.txt`-bestand (virtueel pad, bv. `workspace/manifest.txt`)
met `<module>: <dep1> <dep2> ...` per regel, paden relatief aan de
manifest-locatie. Het geopende bestand is altijd de entry-module (geen
apart entry-veld — dat voorkomt dat het veld en het daadwerkelijk
gecompileerde bestand uit elkaar kunnen lopen).

**Hulp bij het manifest** ("Genereer suggestie"): een heuristische,
tekstuele naam-scan (dezelfde aanpak als `sapl_compiler/tools/
suggest_manifest.py`, hier zelfstandig in kale JS herschreven, geen
call-graph-analyse) door de `.cfp`-bestanden in de opgegeven scope-map —
een startpunt om te controleren en aan te vullen, geen afgeleide
waarheid. Opent de suggestie als nieuw, nog niet opgeslagen tabblad op
het manifestpad; controleer/bewerk en klik gewoon **Opslaan** zoals bij
elk ander bestand.

**Geen "force herbouw"-optie** (in tegenstelling tot de CLI/Workbench-
versie): zonder een echt bestandssysteem is er geen persistente "laatst
gebouwde versie" tussen paginaherladingen om tegen te vergelijken, dus
elke build herbouwt hier altijd alle modules opnieuw.

### Sapl+ REPL (⌨️ REPL)

Client-side poort van [`sapl_compiler/tools/repl_retag.py`](../sapl_compiler/tools/repl_retag.py)
(zie [`../repl/README.md`](../repl/README.md)
voor de volledige gebruikershandleiding, gedeeld met de terminal- en
Workbench-versies) — de derde, gedrag-identieke implementatie van
dezelfde sessie-logica, hier tegen `engine/worker.js`'s WASM-VM-
instanties in plaats van een los proces of subprocessen. Hergebruikt
dezelfde primitieven als de "modules"-backend hierboven (sinds 5
december 2026 de REPL in Sapl, `repl_sapl/build/mini_repl.jvb`, met de
frontend en compiler van Toolchain v2 erin).

Klik **⌨️ REPL** in de kopbalk om het REPL-tabblad te openen. Typ een
expressie (Enter of **Uitvoeren**) of `:def naam ... = ...` voor een
eigen functie/ADT, of `:type <expr>` voor het afgeleide type (via
de typechecker van Toolchain v2); de belangrijkste commando's hebben ook een eigen
knop (**Historie**, **Undo**, **Functies**, **Reset**), plus `:load`/
`:save` met een eigen padveld. Geen Start/Stop nodig — de sessie leeft
zolang de pagina open blijft.

**📁 Voorbeeld laden** — een keuzelijst boven het `:load`-padveld, gevuld
met de `.cfp`-bestanden in [`repl_examples/`](../websapl/repl_examples/)
(`primes.cfp`, `fib.cfp`, `hamming.cfp`, `queens.cfp`, `twice.cfp`,
`maybe_demo.cfp`) — allemaal al geverifieerd te laden zonder botsingen.
Kiezen laadt meteen (`:load repl_examples/<bestand>`), geen pad zelf
hoeven te typen. Nieuw voorbeeld toevoegen: zet het `.cfp`-bestand in
`websapl/repl_examples/` en draai `node websapl/tools/build_manifest.js`
opnieuw (regenereert `manifest.json`/`js/manifest.js`, waar de keuzelijst
zijn lijst uit haalt) — controleer wel eerst met `:load` in de terminal-
REPL of het bestand schoon laadt (geen botsing met de prelude anders dan
de getolereerde identieke-tekst-gevallen, zie
`../repl/README.md`'s "Bekende beperkingen").

**Twee verschillen met de terminal-/Workbench-versies**, allebei
inherent aan het ontbreken van een echt bestandssysteem:
- `:load <pad>` leest het bestand uit de bestandsboom/al-geopende
  tabbladen/localStorage (dezelfde bestandsresolutie als de modules-hulp
  hierboven), niet van schijf.
- `:save <pad>` opent de sessie als nieuw, nog niet opgeslagen tabblad
  op dat pad — klik daarna zelf op **Opslaan** om 'm echt te bewaren
  (in `localStorage`), in plaats van meteen naar schijf te schrijven
  zoals de terminal-versies.

Zie ook `parser_combinators/README.md` voor meer over Sapl+ specifiek,
`lamlift/README.md` voor `.lfp`, en `paper_examples/README.md` voor de
voorbeelden uit het onderliggende paper.

---

## Starten

Start de lokale ontwikkelserver via Node.js:

```bash
cd websapl
node server.js
```

Open vervolgens je browser op:
👉 **[http://localhost:8080](http://localhost:8080)**

---

## Systeemeisen & Bouwen van WebAssembly

De voorgebouwde WASM-bestanden (`websapl/engine/jmvm.{js,wasm}`, de VM, en
`websapl/engine/jvbtool.{js,wasm}`, de tool hieronder) zijn al meegeleverd.
Wil je ze opnieuw compileren vanuit de C++-bronbestanden? Zorg dat de
Emscripten SDK geïnstalleerd is (`~/emsdk`) en draai vanuit de repo-root:

```bash
bash websapl/tools/build_wasm.sh
```

De engine leest alleen het binaire laadformaat `.jvb`
(`laadformaat/ANALYSE.md`; sinds 11 oktober 2026 zonder tekstlezer, net als
de native VM: `parser_geen_tekst.cpp` in plaats van `parser_tekst.cpp`). De
worker haalt de compilers in `engine/` en de REPL
(`repl_sapl/build/mini_repl.jvb`) als `.jvb` op (samen 5,4 i.p.v. 14,1 MB, en
niets te tokenizen); de `.jvb`'s komen met `sync_from_repo.js` uit de repo
(`laadformaat/jvb_bijwerken.sh`). `core.jvb` schrijft in de worker
ook `.jvb`. De tekst in het jmvm-tabblad komt uit de tool-wasm `jvbtool`
(`jvb2jmvm`, byte voor byte de tekst die `./jvb2jmvm` native schrijft), en tekst die
alleen als tekst bestaat (een bewerkt `.jmvm`-tabblad, een `.jmvm` uit de
bestandsboom) zet dezelfde tool om (`jmvm2jvb`) voordat de VM hem krijgt.
Toetsen: `node websapl/tools/jvb_paths_test.js` (Node) en
`node websapl/tools/jvb_browser_test.js` (headless Chrome).

Voor de REPL in Sapl (`repl_sapl/`, de berichten `RSAPL_EVAL`/`RSAPL_RESET`
in de worker) heeft de VM de lader die zelf gecompileerde stukken in het
lopende programma zet, en `jmvm_rs_start`/`jmvm_rs_feed` (pauzeren bij
`readLine`). Van 7 tot 11 oktober 2026 stond dat achter
`-DLOAD_CODE_EXPERIMENT`; nu zit het in elke build.

`-fwasm-exceptions` (sinds 6 oktober 2026) is voor de vangbare fouten
(`try` vangt ook `error` en VM-fouten, `docs/sapl_programmeer_regels.md` §9)
en de lader, die C++-uitzonderingen gebruikt. Gemeten in Node: de VM even
snel (binnen de ruis). Tot 8 oktober 2026 stond er ook `-DIMAGE_API` (het
blijvende beeld van het oude notebook); zonder is `jmvm.wasm` 203 i.p.v.
261 KB.

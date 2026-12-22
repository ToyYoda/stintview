# StintView – Hinweise für Claude

**Zuerst lesen:** [docs/SPEC.md](docs/SPEC.md) – maßgebliche Spezifikation (Anforderungen A1–A16, Entscheidungen, Architektur, Protokoll, iRacing-/VR-Messergebnisse §5, Release-Ablauf, Fallstricke, Backlog). Was dort als untersucht/verworfen steht, nicht erneut untersuchen. `docs/konzept.md` ist historisch.

## Zusammenarbeit

- Nutzer: Philipp, Teamchef von Outcast Endurance; Kommunikation auf **Deutsch**.
- **Lokale Commits sind ok. Pushen, Tags/Releases** und andere Schritte nach außen **vorher bestätigen lassen** (Philipp sagt z. B. „ja, pushen und v0.9.1 veröffentlichen“).
- Firewall-/Systemeinstellungen macht Philipp selbst. Seine echte StintView-Installation und sein Profil nie anfassen.
- GitHub-Issue #1 (Wetter-Vorhersage) ist geschlossen: Vorhersage verworfen (02.10.2026, Begründung SPEC §5) – nicht erneut untersuchen.
- Bei Änderungen an Anforderungen, Architektur, Protokoll oder Release **SPEC.md mitpflegen**; bei sichtbaren Funktionen auch `ANLEITUNG.md` (de), `INSTALL.md` (en, mit den englischen UI-Bezeichnungen) und `docs/TESTPLAN.md`.

## Prüfen

- `pnpm test` (vitest), `pnpm -r typecheck`, Website-Build `node site/build.mjs` (prüft lokale Links und Platzhalter).
- **Jeder neue UI-Text** in beide Wörterbücher: `apps/overlay/src/i18n.ts` (Panels, Einrichtungsfenster; TypeScript erzwingt alle Schlüssel im Englischen) und `apps/overlay/electron/i18n.cjs` (Tray, Dialoge, Kürzel, Meldungen). Der Recorder liefert keine fertigen UI-Texte, sondern Codes (z. B. Kamera-Ergebnis `code` + `vars`).

## Testversion starten (ohne Philipps Installation zu stören)

- Testprofil: `STINTVIEW_HOME=<scratchpad>/app-home` (eigene Einstellungen, ohne Team). Mit Team: Planner lokal starten (docs/PLANNER.md) und `STINTVIEW_CLOUD_ORIGIN=http://localhost:8797` setzen (wirkt nur zusammen mit `STINTVIEW_HOME`; außer Loopback nur https), dann im Reiter Team verbinden. Bauen: in `apps/overlay` `npx vite build && node scripts/bundle.mjs`; starten im Hintergrund: `STINTVIEW_HOME=… npx electron . --remote-debugging-port=9333`.
- Alternativversion „Backseat Racer“ (SPEC A20): zusätzlich `STINTVIEW_BRAND=backseat` setzen (gleicher Oberflächen-Build). Installer lokal: `pnpm --filter @stintview/overlay dist:backseat` → `apps/overlay/release-backseat/`. Beim Prüfen gepackter Dateien nichts ins Projekt entpacken (überschreibt z. B. `package.json`).
- Steuern/Screenshots: `node scripts/cdp.mjs eval "<js>" "<route>"` bzw. `shot <datei.png> "<route>" [selector]`; Route = Ende der URL (`#/setup`, `#/`, `#/widget/<id>`), in Git-Bash mit `MSYS_NO_PATHCONV=1`. `eval` wartet nicht auf Promises.
- **Testprozesse nur gezielt beenden** (Electron/Node-Prozesse, deren Kommandozeile `stintview` bzw. `recorder.cjs|demo-standings|fake-hazard|cdp.mjs|main.ts replay` enthält) – **nie** `taskkill /IM StintView.exe` (trifft die echte Installation).
- Wenn der Monitor schläft, liefert das Monitor-Overlay keine Screenshots: Ausgabe auf VR stellen und die Offscreen-Seiten `#/widget/<id>` ganz (ohne Selector) aufnehmen – ohne laufendes SteamVR erscheint nichts in einer Brille.

## Daten für Tests

- Demo-Daten laufen seit A33 statt des Recorders in der App: mit `node scripts/bundle.mjs --demo` bauen, dann beim Start der Testversion `STINTVIEW_DEMO="demo-standings [--best]"` (Position, Boxenstopp, Sprit; `--best` = Qualifying) oder `STINTVIEW_DEMO=fake-hazard` (Unfall voraus) setzen. Mit verbundenem Planner gehen die Daten auch ans Team. Vor einem Installer ohne `--demo` neu bauen.
- Weitere Werkzeuge in `apps/recorder/src/dev/` (`npx tsx …`): `pitloss-from-ibt.ts` (Boxengassen-Verlust aus .ibt), `fuel-from-ibt.ts` (Sprit-Runden, die das Panel aus einer .ibt bekäme), `race-starts-from-ibt.ts` (wie iRacing beim Start zählt).
- Echte Aufzeichnung abspielen: `npx tsx src/main.ts replay <datei.ibt> --speed 30 --start <min>` (in `apps/recorder`). Gute Datei: `D:\iRacing\telemetry\porsche992rgt3_suzuka grandprix 2026-05-16 11-12-21.ibt` (Boxenstopps Min. 62 und 123). Ohne App gibt der Recorder nur sein Protokoll aus. Der Planner merkt sich die aktive Session 5 Minuten: zwischen Wiedergabe, Demo und fake-hazard so lange warten oder den lokalen Planner neu aufsetzen, sonst zeigt die App „andere Session“.
- Den Recorder **der App** eine Aufzeichnung abspielen lassen (z. B. Anzeigen ohne Team, SPEC A21): `STINTVIEW_REPLAY=<datei.ibt> STINTVIEW_REPLAY_OPTS="--speed 2 --start 58"` beim Start der Testversion setzen. Testprofil ohne Team = nicht mit dem Planner verbunden.
- .ibt-Dateien enthalten keine `CarIdx*`-Werte – Position/Boxenstopp/Überrundungen nur mit Demo-Daten oder live testbar.
- Philipps Telemetrie-Ordner: `D:\iRacing\telemetry` = `OneDrive\Documents\iRacing\telemetry`; Garage 61 und VRS laden die .ibt-Dateien hoch (deshalb kein Aufzeichnungs-Neustart-Trick, siehe SPEC §5).

## Website-Screenshots

- Deutsch in `site/assets/`, Englisch in `site/assets/en/` (Vorlage nutzt `{{SHOTS}}`). Echte Namen auf Bildern durch „Outcast Endurance“ ersetzen; im App-Bild Version (die Testversion zeigt „Testinstanz“ statt der Version) und Standardkürzel (Strg+Umschalt+O/J/K) setzen, weil die Testversion Ausweichkürzel bekommt.

## Release

- `CHANGELOG.md`: Abschnitt `## x.y.z – TT.MM.JJJJ` oben ergänzen (deutsch, aus Nutzersicht) – wird zum Text des GitHub-Releases; fehlt er, bricht der Workflow vor dem Veröffentlichen ab.
- SPEC.md: Kopfzeile „Stand: …, Version x.y.z.“ und Release-Liste ergänzen, committen, `git push origin main`, `git tag vX.Y.Z && git push origin vX.Y.Z`. Der Workflow baut Installer + `latest.yml`; die App aktualisiert sich selbst.
- `gh` ist nicht installiert: Status über `https://api.github.com/repos/ToyYoda/stintview/actions/runs` und `/releases/tags/vX.Y.Z` prüfen. Pages baut bei jedem Push auf main.

## Stolperfallen beim Arbeiten

- Bash-Heredocs mit Anführungszeichen/Backslashes gehen leicht kaputt: größere Python-Hilfsskripte mit dem Write-Tool als Datei anlegen und dann ausführen.
- Dateien mit `\u…`-Escapes nicht per sed bearbeiten (Backslashes gehen verloren).

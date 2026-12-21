# StintView – Testplan mit dem Team

## A32 · Abnahme vor dem Pilotbetrieb

Stand Teilplan 6 am 18.12.2026 auf `1946f75` mit lokalen Arbeitskopie-Änderungen. `pnpm test` 301 bestanden, `pnpm -r typecheck`, `node site/build.mjs` und `pnpm --filter @stintview/planner-web build` erfolgreich. Push-Dienst simuliert. Kontowechsel, Entzug einer von zwei Mitgliedschaften, verspätete Antwort nach geänderter Prognose und Sprache nach Neustart des Service Workers geprüft. Der separate Teilplan 7 ist nicht Teil dieses Testlaufs.

**Nacharbeit vom 21.12.2026.** Automatisch geprüft: Verfügbarkeit in offenen Entwürfen, Anfrage über einen Rundenwechsel, überfälliger Stopp und vergessenes Rennende über den Alarm, Suche mit vier und fünf Personen sowie engen Zeitfenstern, stille Lebenszeichen, Sperre samt Link, Übergabe der Teamleitung, Edge-Push-Adressen. Im Browser mit dem Abnahmeserver zusätzlich:

1. Die eigene Verfügbarkeit auf die ersten Stunden kürzen. Vor dem Speichern muss der Hinweis „Noch nicht gespeichert“ erscheinen. Danach sind die übrigen Felder schraffiert und falsch eingeteilte Stints gelb umrandet. **Neu generieren** darf dort niemanden mehr einplanen.
2. Bei 1.440 und 1.920 px Breite müssen alle 21 Stints ohne seitliches Scrollen sichtbar sein, bei 375 px scrollt nur der Plan.
3. Rennen starten, einchecken, Seite neu laden. Es darf kein neuer Check-in nötig sein. In einem zweiten Tab dürfen Lebenszeichen keine Netzwerkanfragen auslösen.
4. Im gekoppelten Probelauf länger fahren als geplant. Der nächste Dienst muss spätestens nach fünf Minuten nachrücken, eine offene Anfrage die nächste gewertete Runde überstehen. Noch offen mit echtem Simulator.

**Eigener Server.** `pnpm --filter @stintview/planner-web build`, dann `pnpm --filter @stintview/cloud selfhost:smoke` muss `SMOKE OK` melden. Auf dem Server nach [HEIMSERVER.md](HEIMSERVER.md): Discord-Anmeldung, Team anlegen, neu starten, Desktop koppeln, Push auf einem Handy, Container-Neustart kurz vor einer fälligen Erinnerung, Sicherung zurückspielen. Noch offen auf echter Hardware.

| Bereich | Lokale Prüfung ab Repository-Wurzel | Ergebnis und verbleibende Prüfung |
| --- | --- | --- |
| 1 · Zugriff | `pnpm exec vitest run apps/cloud/src apps/overlay/electron/cloud-auth.test.mjs` | Lokale Anmeldung mit Testantworten, Gerätebindung und Widerruf geprüft. Echte Discord-Konfiguration offen. |
| 2 · Cloud-Verbindung | `pnpm exec vitest run apps/overlay/electron/cloud-link.test.mjs apps/cloud/src/live.test.ts` | Simulierter Ausfall beim Fahrerwechsel mit isoliertem STINTVIEW_HOME. Verbindungsstatus wechselt, lokale Meldungen laufen weiter, alte Quelle verworfen, neuer Stand ohne vorherige Boxeneinfahrt. Kein 24-h-Test auf Cloudflare. |
| 3 · Kalender | `pnpm exec vitest run apps/cloud/src/catalog.test.ts apps/cloud/src/catalog-list.test.ts apps/planner-web/src/calendar.test.ts packages/planner/src/endurance/availability.test.ts`, `selfhost:smoke` | Import, Korrekturen, Zeitfenster und Fahrzeugzuordnung lokal geprüft. Rennliste 2027 S1 aus dem offiziellen Saisonplan (GT Endurance Series, Global Endurance Tour), nur zulässige Starts, Abruf durch den Server beim Start. Special Events ohne Startzeiten fehlen noch. |
| 4 · Stintplan | `pnpm exec vitest run packages/planner/src/endurance packages/planner-ui` | Vergleich mit vollständiger Suche im kleinen Fall, synthetisches 24-h-Rennen, Regeln und Bearbeitung geprüft. Keine Garantie für ein Optimum bei Zeitlimit. |
| 5 · Rennbetrieb | `pnpm exec vitest run apps/cloud/src/live.test.ts apps/overlay/src/endurance apps/recorder/src/course` | Simulation mit abgegrenztem Testprofil, manuelle Boxenereignisse und Dienstprotokoll. Simulatorbetrieb, vollständige Kartenrunde und echte Spa-Kalibrierung offen. |
| 6 · Mobilbetrieb | `pnpm exec vitest run apps/cloud/src/reminders.test.ts apps/cloud/src/requests.test.ts apps/cloud/src/push.test.ts apps/planner-web` | 360-px-Test in isoliertem Electron-Profil mit lokaler D1, sechs Testkonten und aktiviertem Service Worker. Offline neu geladen, Version 8 mit Diensten sichtbar, keine API-Antwort im statischen Cache. Nach Wiederverbindung drei ungelesene Nachrichten, nach Lesebestätigung zwei. Nach Abmeldung kein lokaler Plan. Echte Handyinstallation und Push-Zustellung offen. |

**Erinnerung und Ankunft.** Einen Block aus zwei Fahrstints und einem direkt anschließenden Spotterdienst anlegen. Einmal 30 Minuten vor dem ersten Dienst erinnern. Bei fehlendem Check-in 20 Minuten vor Beginn das Team informieren. Mit Vorstart-Check-in wiederholen. Einen Neustart vor Fälligkeit simulieren. Anschließend den Start um drei und dann nochmals um drei Minuten verschieben. Gegenüber der letzten Meldung sind es sechs Minuten, daher genau eine neue Änderungsmeldung erwarten.

**Live-Boxenstopps**

Für den Dienstverlauf zwei Geräte desselben Teammitglieds am selben Auto einchecken. Anwesenheit nur einmal zählen. Ein weiteres Mitglied übernimmt ausdrücklich als Spotter. Den Fahrerwechsel aus einer bestätigten Quelle testen. Verbindung trennen und nach drei Minuten prüfen, dass die unsichere Anwesenheit beim letzten Kontakt endet. Der offizielle Dienst darf durch den Verbindungsabbruch nicht auf eine andere Person wechseln. Nachtrag und Export am Rennende mit unvollständiger Rundenzuordnung prüfen.

Für zwei baugleiche Fahrzeuge die Meldung der Recorder-Quelle prüfen. Nur die passende Zuordnung darf die Session koppeln. Eine Einfahrt vor dem Planstart darf keinen negativen Stint erzeugen. Im Beispiel um 16:32 Uhr die Ansage für die nächste Einfahrt prüfen, widerrufen und für die folgende Runde wiederholen. Die Testwerte für Pace und Distanz unterscheiden sich. Prognosen 16:35 und 16:37 Uhr, ursprünglicher Wechsel 16:58 Uhr, tatsächliche Einfahrt 16:36 Uhr. Zwei ungeklärte Durchfahrten erfassen und getrennt bestätigen.

Strategievergleich (A32 7.2) im laufenden Testrennen: ohne Alternative muss **Manuell umplanen** erscheinen, bei einer oder drei Alternativen genau diese Anzahl mit allen Folgestints. Eine bedingte Alternative darf erst nach angenommener Anfrage übernommen werden. Ohne Antwort meldet der Server eine fehlende Zusage, im Browser mit dem Hinweis „Zusage fehlt noch“. Nach einer Ablehnung rechnet der Vergleich neu und bietet den früheren Einsatz nicht mehr an. Nach angenommener Zusage bleibt eine Alternative, die den früheren Einsatz behält, übernehmbar. Die Übernahme muss auch aus der Pitwall gelingen. Nach einer manuellen Änderung muss eine zuvor berechnete Alternative mit „Änderung nicht gespeichert“ scheitern. Automatisch rechnet der Planner nur bei gekoppelter Session. Eine von Hand gesetzte Stintdauer muss nach Übernahme einer anderen Alternative (etwa Reparatur) gleich bleiben. Bei unbekanntem Pace-Verlust zeigt Fuel Saving „Netto bis zu“ hinter Alternativen mit bekanntem Effekt. Zugeklappt rechnet die Pitwall nicht von selbst.

KI-Erklärung (A32 7.3, Abnahme Teilplan 7): Vergleich mit null, einer und drei Alternativen je einmal ohne KI und einmal mit Stub (`apps/cloud/src/explain.test.ts`). Ohne KI zeigt **KI-Erklärung anfordern** „Keine KI-Erklärung verfügbar“ und der Vergleich bleibt gleich. Mit Stub erscheinen nur Platz und Faktoren bekannter Alternativen mit den lokal berechneten Zahlen. Die Anfrage enthält keine Namen, Fehler und Zeitüberschreitung ändern weder Version noch Alternativen. Die Pitwall zeigt keinen Knopf.

**Stintlänge und Pflicht**

Lokaler Browserdurchlauf mit sechs fiktiven Teammitgliedern, Miniflare und Spa über 24 Stunden. Je Fahrer 101 s und 2,6 l eintragen, alle sechs als gemeldet markieren. Bei 100 l Tank, ohne Reserve und 75 s Boxenverlust Plan erzeugen und speichern. Fahrer per Drag ändern und verwerfen. Finalisieren und in zweiter Ansicht bei 360 px Breite öffnen. Im Test zeigten beide Ansichten Version 8, 35 Pflichtrunden und gesperrte Bearbeitung. Das ist ein synthetischer Test ohne Discord und ohne Live-Telemetrie.

- Tank 100 l, Reserve 1 l, Verbrauch 3,4 l und Rundenzeit 141,35 s. Ohne Service folgt der zweite Stint nach 4.099.150 ms. Einen manuellen 40-Minuten-Stint nach 20 Minuten aktualisieren. Der geplante Wechsel bleibt unverändert.
- Für zwei gemeldete Fahrer bei 100, 104 und 105 Runden jeweils 13, 13 und 14 Pflichtrunden prüfen. Reine Crew darf den Nenner nicht vergrößern. Bei verzögerten Fahrerwertungen mit 20 zugeordneten von 30 gefahrenen Runden die zehn offenen Runden prüfen.
- Einen Dienst mit nur 19 Minuten Vorbereitung eintragen und die Warnung prüfen. Bei einem direkt anschließenden Spottereinsatz keine weitere Vorbereitung verlangen. Individuelles Limit für aktive Stints nach Rollenwechsel prüfen.

**Kalender, Meldung und Fahrzeuge**

Für den Konflikttest zwei Tabs mit derselben Planversion öffnen. Nach einer Zuordnung im ersten Tab darf der zweite keine veraltete Änderung durchsetzen. Eine identische Wiederholung nach verlorener Antwort darf nur eine Folgeaktion erzeugen. Bei Verbindungsverlust prüfen, dass der letzte Stand lesbar bleibt und Änderungen erst nach dem Neuladen des aktuellen Stands wieder möglich sind.

1. Als Administrator [vier Beispieltermine](fixtures/planner-demo.json) prüfen und veröffentlichen. Erneuter Import mit vertauschter Reihenfolge der JSON-Felder darf keine Korrektur ergeben.
2. Als Teamleitung einen Termin auswählen, zweites Fahrzeug hinzufügen und danach die Startzeit der Quelle korrigieren. Die vorhandene Rennkopie muss unverändert bleiben und den abweichenden Stand anzeigen.
3. Als Mitglied auf einem schmalen Bildschirm zwei getrennte Fenster über ein Wochenende speichern. Nach Neuladen eines entfernen und Grenzen für den Termin ändern. Andere Termine und Profilvorgaben bleiben unverändert. Fahrzeugverwaltung darf für Mitglieder weder im Browser noch per API erlaubt sein.
4. Europe/Berlin am 25.10.2026 von 02:30 Uhr Sommerzeit bis 02:30 Uhr Winterzeit ergibt 60 Minuten. Am 29.03.2026 ist 02:30 Uhr ungültig.

Teilplan 2 am 17.12.2026 lokal mit `pnpm exec tsx apps/cloud/src/dev/race-load.ts --hours 24` simuliert. Ein Sender, synthetische Eingaben, Fahrerstatus, unveränderte Wertung, keine Rennhistorie. 891.199 Pakete, 8.557 Alarme, 8.558 Alarmplanungen, 8.559 Checkpoints, ein Wiederanlauf und keine simulierten Ausfälle. Hochrechnung 53.118 Objektanfragen und 10.800 GB-s. Noch offen sind Netzwerk, reale Kontingente, dynamische Wertungen und weitere Nutzer.

Lokaler Nachweis 17.12.2026: Basis 207 Tests. Nach Teilplan 1 bestanden 213 Tests sowie Typecheck und Website-Build. Wrangler-Simulation liefert 200 für den Gesundheitscheck und 401 ohne Sitzung. Isolierter Electron-Test zeigt „Pair device in browser“ im Team-Reiter. Keine Anmeldung mit echten Konten.

Nur Testkonten, isoliertes Profil und lokale Bindungen verwenden. [Entwicklungsstand und Rundgang](PLANNER.md). Für den Test mit echten Konten ist eine separate Freigabe erforderlich.

- [ ] Discord simulieren. Fremder oder wiederverwendeter Anmeldezustand scheitert. Ausschließlich der konfigurierte Administrator kann ein Team anlegen.
- [ ] Mit zwei Mandanten und wiederholtem Beitritt testen. Widerruf, Linkrotation, Rechte nach einem Verbindungsabbruch und Sperre des alten Links prüfen.
- [ ] Desktop koppeln und entkoppeln. Kein dauerhafter Schlüssel in URL, Logs oder Renderer. Gerätefreigabe nach zwei Minuten ungültig.
- [ ] Teamexport ohne fremde Kontokennungen und Tokens. Löschung bei Verbindungsabbruch wiederholen. Keine doppelte Wirkung.
- [ ] Einen Fahrer und zwei Zuschauer koppeln. Ausfall und Wechsel während einer Session auslösen. Veraltete Pakete der früheren Quelle dürfen den neuen Fahrer nicht überschreiben.
- [ ] Doppelten Sender, Training während des Rennens, Widerruf am geöffneten Gerät und zweiten Fahrzeugeintrag testen. Lokale Anzeigen bleiben ohne Cloud nutzbar.
- [ ] Im 24-h-Test Nutzdaten, Kontrollnachrichten, eingehende Anfragen, Laufzeit, Datenbanklast und Übertragungslücken getrennt zählen. Reale Abrechnungstage und rollierende 24 Stunden vergleichen.

Gilt ab **Version 0.5.0** (Block 4: „Unfall voraus“). Ziel: alle Funktionen einmal unter echten Bedingungen prüfen – mehrere PCs, Internet, echte iRacing-Session, Fahrerwechsel, gelbe Flaggen, VR.
Hintergrund zu jeder Funktion: [SPEC.md](SPEC.md). Installation: [ANLEITUNG.md](../ANLEITUNG.md).

Dauer: **Vorbereitung ~20 min pro Person (einmalig), Test-Session ~90 min.**

---

## 1. Rollen

| Rolle | Wer | Aufgabe |
|---|---|---|
| **H** – Host | Philipp (Teamchef) | betreibt den Team-Server in StintView, leitet den Test, sammelt Ergebnisse |
| **A** – Fahrer A | Teammitglied 1 | fährt das **Team-Auto** |
| **B** – Fahrer B | Teammitglied 2 | übernimmt das Team-Auto beim Fahrerwechsel; fährt in Block 4 ein **zweites Auto** („Unfall-Auto“) |
| **Z** – Zuschauer | wer gerade nicht fährt (oft H) | schaut die Session in iRacing zu, prüft Overlay und Kamera-Sprung |

Mindestens **3 Personen** (H/Z, A, B). H kann Z sein. Mit 4 Personen wird es entspannter.
Kommunikation während des Tests: **Discord-Sprachkanal**. Ein Protokollführer (am besten H) notiert Uhrzeiten auffälliger Ereignisse.

---

## 2. Voraussetzungen (vor dem Testtermin erledigen)

### Alle

- [ ] **StintView 0.3.0** installiert (Download: <https://toyyoda.github.io/stintview/>). Version steht oben im StintView-Fenster. Ältere Versionen verbinden sich nicht (Protokoll v3).
- [ ] Team beigetreten (Server-Adresse + Einladungscode von H).
- [ ] iRacing im **randlosen Fenstermodus** (für das Monitor-Overlay).
- [ ] Discord läuft.
- [ ] Wer VR testet: SteamVR-Headset einsatzbereit.

### Host (H)

- [ ] Router: Portweiterleitung **TCP 8787** auf den eigenen PC (UDP nicht nötig), PC mit fester interner IP.
- [ ] DynDNS-Name eingerichtet oder aktuelle öffentliche IP notiert.
- [ ] In StintView: **Team-Server auf diesem PC** an; Windows-Firewall-Abfrage wurde erlaubt.
- [ ] Einladungscode + Adresse (`name.dyndns.org:8787`) ans Team geschickt.
- [ ] iRacing: **gehostete Session** vorbereitet (siehe Abschnitt 3).

### Vortest der Verbindung (5 min, am Vortag möglich)

Ein Teammitglied tritt bei und schaut im StintView-Fenster auf den Status.

| # | Schritt | Erwartet | Ergebnis |
|---|---|---|---|
| V1 | Teammitglied: *Team beitreten* mit Adresse + Code | Status **Team-Server: verbunden** | |
| V2 | H: StintView-Menü → *Protokolle öffnen* → `server.log` | Zeile `recorder connected: <Name>` | |

Klappt V1 nicht („Server nicht erreichbar“): Portweiterleitung, Firewall, Adresse/Port prüfen – erst dann weiter.

---

## 3. iRacing-Session einrichten (H)

Eine **gehostete Session** (Hosted), z. B. auf einer kurzen Strecke mit schnellen Runden (Nürburgring GP, Spa o. ä.) – längere Strecken machen die Sprit-Tests zäh.

- Genug Startplätze für alle, **Practice-Session mit langer Dauer** (≥ 90 min).
- **Teamrennen/Fahrerwechsel** aktivieren, damit A und B dasselbe Auto teilen können (A und B müssen im iRacing-Team eingetragen sein). Geht das nicht, Block 3 (Fahrerwechsel) in einem echten Team-Event nachholen.
- Lokale Gelbphasen kommen automatisch. Optional **Full Course Cautions** an, um auch Caution zu testen.
- Gleiches Auto für alle, das Tankstopps und Reifenwechsel hat (z. B. GT3).

Alle mit StintView treten der Session bei. Wer nicht fährt, geht als **Zuschauer** in die Session (Watch/Spectate) – die Kamera-Funktion wirkt nur in der eigenen iRacing-Ansicht.

---

## 4. Testablauf

Jeder Testfall hat eine ID. In die Spalte **Ergebnis** eintragen: ✅ ok, ⚠️ geht mit Einschränkung, ❌ Fehler – plus kurze Notiz und **Uhrzeit**.

### Block 1 – Installation & Verbindung (10 min)

| # | Wer | Schritt | Erwartet | Ergebnis |
|---|---|---|---|---|
| 1.1 | alle | StintView-Fenster öffnen (Klick auf das rote „O“ in der Taskleiste) | Version **0.3.0**, Status *Team-Server: verbunden* | |
| 1.2 | alle | iRacing-Session betreten | Status *iRacing läuft* (bzw. *nicht im Auto*) | |
| 1.3 | Neuinstallation (mind. 1 Person auf einem PC ohne Node.js) | Setup laden, SmartScreen „Trotzdem ausführen“, beitreten | StintView startet, verbindet sich; kein weiteres Programm nötig | |
| 1.4 | alle | Menü → *Anzeigen einblenden* an, *am Monitor* gewählt | Kopfzeile oben links: „Niemand im Auto“, grauer Punkt | |

### Block 2 – Ein Fahrer, alle schauen zu (20 min)

A fährt das Team-Auto, alle anderen schauen A in iRacing zu.

| # | Wer | Schritt | Erwartet | Ergebnis |
|---|---|---|---|---|
| 2.1 | A | ins Auto, losfahren | bei allen: Kopfzeile **A** mit grünem Punkt, Auto · Strecke; A selbst: Status *Du fährst – dein Team sieht deine Daten* | |
| 2.2 | Z | Eingaben-Anzeige beobachten | Lenkung/Gas/Bremse laufen flüssig, passen zu dem, was man im Bild sieht (Verzögerung < ~0,5 s gefühlt) | |
| 2.2a | Z | Eingaben-Anzeige beim Anbremsen beobachten | „max … %“ passt zum höchsten Punkt der roten Kurve in der Kurve, rot gestrichelte Linie über der Bremszone, weißer Strich am Bremsbalken; bleibt auf der Geraden stehen und wird erst beim nächsten Anbremsen ersetzt | |
| 2.1b | alle | in der Startaufstellung und in der Einführungsrunde Position, Relative und Wertung ansehen | Positionen = Startaufstellung aus dem Qualifying (wie in iRacing), nicht die Reihenfolge auf der Strecke und nicht nach Startnummer; ab Grün wieder laufend auf der Strecke | |
| 2.2b | A | Rennen mit Einführungsrunde (fliegender Start) oder stehendem Start | Sprit-Panel: keine Runde 0 bei den Balken; Ø 3/Ø 5 und „Runden übrig“ erst ab Runde 1 | |
| 2.2c | A | Rennstart (stehend und fliegend): Runde 1 zu Ende fahren | Sprit-Panel: Balken „1“ mit dem Verbrauch der ersten Rennrunde, *Letzte* gefüllt | |
| 2.2d | A | in der Box aussteigen, wieder einsteigen, weiterfahren | nach Outlap (grau) zählt jede weitere Runde wieder, auch im Ø | |
| 2.3 | A | 3 fliegende Runden fahren | Sprit: *Letzte*, *Ø 3* gefüllt, *Runden übrig* plausibel (Tank ÷ Verbrauch) | |
| 2.4 | A | Boxenstopp **mit Tanken und 4 neuen Reifen** | Sprit: Box-Runde als **grauer Balken**, nicht im Durchschnitt, keine negativen Werte | |
| 2.5 | Z | nach dem Stopp Reifen-Anzeige | „gemessen Stopp Runde X“, Karkasstemperaturen + „Stopp xx %“, km auf dem Satz startet bei ~0 | |
| 2.6 | A | 2 weitere Runden | Reifen: geschätztes Profil sinkt langsam, km steigt | |
| 2.7 | A | kurz in die Box ohne Service (nur durchfahren) | nichts springt unerwartet | |
| 2.8 | alle | einer schließt iRacing kurz (nicht A) | bei ihm Status *iRacing nicht aktiv*, Overlay zeigt weiter A | |

### Block 3 – Fahrerwechsel (15 min)

A fährt, B übernimmt dasselbe Team-Auto.

| # | Wer | Schritt | Erwartet | Ergebnis |
|---|---|---|---|---|
| 3.1 | A → B | regulärer Fahrerwechsel in der Box | Overlay wechselt binnen **~5 s** auf **B**; A: Status *Nicht im Auto* | |
| 3.2 | alle | Sprit- und Reifen-Historie nach dem Wechsel | Runden und Reifenmessung von A bleiben sichtbar und laufen weiter | |
| 3.3 | B | falls B schon „im Auto“ ist, bevor A raus ist | B: Status *Im Auto – Standby*, danach automatisch *Du fährst* | |
| 3.4 | H | `server.log` | Zeilen `A is no longer active` / `B is now the active driver` in richtiger Reihenfolge | |
| 3.5 | A (nach dem Wechsel) | A verfolgt in iRacing das Team-Auto (Kamera auf dem eigenen Team-Auto), während B fährt | A's StintView: **nicht** *Du fährst*; Overlay zeigt weiter **B**; in A's `recorder.log` **kein** `[car] … in the car` | |
| 3.6 | B (fährt) | iRacing während der Fahrt schließen | Overlay: nach spätestens ~10 s *Niemand im Auto* | |

### Block 4 – Gelbe Flagge & Kamera-Sprung (20 min) – **Hauptziel von 0.3.0**

Aufbau: **A** fährt das Team-Auto. **B** fährt ein **zweites Auto** in derselben Session und ist das „Unfall-Auto“. **Z** schaut als Zuschauer zu, Kamera auf dem Team-Auto.
Absprache über Discord: B fährt ein Stück vor A her und stellt sein Auto dann **neben die Strecke** oder **bleibt auf der Strecke stehen**, ca. 300–1400 m vor A. StintView auf A's PC erkennt das und meldet **UNFALL VORAUS** (iRacing setzt dafür oft **keine** gelbe Flagge – das ist der Grund für diese Erkennung).

> In Block 4 fährt B ein eigenes Auto. StintView zeigt pro Team nur ein Auto an: weil A zuerst sendet, bleibt A angezeigt und B steht auf *Standby* – das ist gewollt (Test 4.9).

| # | Wer | Schritt | Erwartet | Ergebnis |
|---|---|---|---|---|
| 4.1 | B | Auto vor A neben die Strecke stellen und dort **langsam** fahren oder stehen | – | |
| 4.2 | Z | Overlay-Kopfzeile | **UNFALL VORAUS · #.. B · … m · neben der Strecke/steht** blinkt, Knopf **Zum Unfall**; verschwindet mit dem Ende der Warnung (kein Nachlauf) | |
| 4.3 | Z | **Zum Unfall** klicken | iRacing-Kamera springt auf **B** in **Far Chase**; Meldung „#.. B“; iRacing behält den Fokus (Tastatur/Maus in iRacing gehen weiter) | |
| 4.3a | B | nur kurz mit Tempo über die Tracklimits fahren | **keine** Meldung | |
| 4.3c | B | erst steht B (Meldung), dann fährt B weiter; A bleibt im Auto | Meldung verschwindet ~5 s danach (spätestens nach 6 s ohne Wiederholung); im `recorder.log` steht `[hazard] clear` | |
| 4.3b | A | nach dem Test: `recorder.log` (Protokolle öffnen) an H | Zeilen `[hazard] …` passend zu den Unfällen | |
| 4.4 | Z | Knopf **Zurück zu A** | Kamera wieder bei A, in der vorherigen Kamera | |
| 4.5 | Z | Wiederholen mit **Strg+Umschalt+J** / **Strg+Umschalt+K** (bzw. Kürzel aus dem StintView-Fenster) | gleiches Verhalten wie 4.3/4.4 | |
| 4.6 | B | diesmal **auf der Strecke stehen bleiben** (Warnblinker, sicherer Abschnitt) | 4.3 findet B mit „steht/langsam“ | |
| 4.7 | B | Auto **weit** (> 700 m) vor A abstellen | **keine** „Unfall voraus“-Meldung; J-Kürzel sucht bis 3 km bzw. zeigt iRacings letzten Unfall | |
| 4.8 | A | während der Fahrt selbst Strg+Umschalt+J drücken | **nichts** passiert an A's Kamera; Meldung „Du fährst gerade …“ | |
| 4.9 | B | Status in B's StintView-Fenster, während A fährt | *Im Auto – Standby*; Overlay aller zeigt weiter nur A (kein Hin- und Herspringen) | |
| 4.10 | Z | Z schaut eine **andere** Session (z. B. offizielles Rennen) und drückt J | Meldung „Du schaust … nicht dieselbe Session wie dein Team“ | |
| 4.11 | alle | Gefühl: Kommt man mit „Zum Unfall“ schnell genug zur richtigen Stelle, um A per Discord zu warnen? Passt der Suchbereich (3 km)? | Notiz | |

### Block 4b – Position (5 min)

| # | Wer | Schritt | Erwartet | Ergebnis |
|---|---|---|---|---|
| 4b.1 | Z | Anzeige **Position** beobachten, während A überholt/überholt wird | Reihenfolge ändert sich sofort beim Überholen (nicht erst an der Ziellinie); P1–3 + 3 vor/hinter A | |
| 4b.2 | Z | Δ-Spalte nach einer Runde | rot/+ bei Autos, die schneller waren als A, grün/− bei langsameren; A's Zeile zeigt A's letzte Rundenzeit | |
| 4b.4 | Z | Spalte **Abstand** mit iRacings Relative (F3) vergleichen | ± ca. 0,5 s gleich; überrundete Autos als „−1 R“ (blau); unter 1 s gelb (vor A) / rot (hinter A), über 3 s ohne Kachel; alle Texte weiß, keine graue Schrift | |
| 4b.5 | Z | Spalte **Reifen** nach einem Boxenstopp eines Gegners bzw. von A | Gegner: zählt ab Boxenausfahrt ab 0; „Box“ während er in der Boxengasse ist; A's Zeile springt nach Reifenwechsel auf 0 | |
| 4b.6 | Z | Flaggen vor den Namen mit iRacings Fahrerliste vergleichen | gleiche Länder; Fahrer ohne Land („Global“) ohne Flagge | |
| 4b.6b | alle | Positions-Panel im Rennen: Spalten Automarke, Team, iR, SR, Reifen | im Teamrennen Teamnamen wie in iRacing, in einem Rennen ohne Teams keine Spalte „Team“; Embleme passen zu den Autos (Mercedes = AMG, Dallara/Ligier als Kürzel); iRating und Lizenz („A 3.45“, Lizenzfarbe) passen zu iRacings Fahrerliste; Reifen H/W bzw. S/M wie im Auto (nach einem Wechsel auf Regenreifen W in Blau); Spalten in den Panel-Einstellungen abwählbar | |
| 4b.7 | Z | im Zweikampf von A (< 1 s) auf Duell-Zeile und Kacheln achten | Duell-Zeile oben zeigt Vorder-/Hintermann mit großem Abstand, Kachel gelb/rot; A's Zeile und Nachbarn größer | |
| 4b.9 | Z | Sprit-Panel im Rennen, unten „Bis zum Ziel“ | Runden bis zum Ziel passen zur Restzeit ÷ Rundenzeit (+ laufende Runde); „Box spätestens Runde N“ passt zu „Runden übrig“; nach dem Stopp „Reicht bis ins Ziel“ bzw. weniger Stopps | |
| 4b.1a | alle | Rennende: Fahrer vor A kommen ins Ziel und steigen aus (oder trennen die Verbindung) | Position von A ändert sich dadurch nicht; Angekommene bleiben in Position/Wertung in der Reihenfolge der Zielankunft, auch wenn ein Späterer auf der Auslaufrunde schneller ist | |
| 4b.8 | Z | Sprit-Panel nach einigen Runden | Liter im Balken, darüber ± zur Vorrunde (grün/rot); nach Boxenstopp-Runde keine Veränderung | |
| 4b.9 | alle | im Training/Qualifying auf das Positions-Panel schauen | Titel „Bestzeiten · …“, Reihenfolge wie iRacings Wertung (F3/Ergebnisliste), Spalten Bestzeit und Δ Runde (A's Bestzeit − seine), kein Abstand/Stint/Duell-Zeile; beim Wechsel ins Rennen wieder Reihenfolge auf der Strecke | |
| 4b.9b | alle | im Training/Qualifying Positions-Panel, Relative und Wertung mit iRacings Wertung (F3 bzw. Ergebnisliste) vergleichen, auch direkt nach einer schnellen Runde | Positionen in allen drei Panels = iRacings Klassenposition (auch im Relative nicht die Reihenfolge auf der Strecke) | |
| 4b.9a | alle | im Training/Qualifying Duell-Panel während A's schneller Runde | eigene Position groß, „→ Pn“ sobald die Runde besser wird, nächstes Auto und fehlende Zeit passen zu iRacings Delta-Anzeige; Boxenstopp-Panel unsichtbar, Sprit ohne „Bis zum Ziel“ | |
| 4b.3 | alle | Mehrklassen-Rennen (falls vorhanden) | nur Autos der eigenen Klasse | |

### Block 4d – Überrundungen (Mehrklassen-Rennen)

| # | Wer | Schritt | Erwartet | Ergebnis |
|---|---|---|---|---|
| 4d.1 | Z | A fährt auf ein langsameres, überrundetes Auto auf | blaue Zeile „Nachzügler“ direkt über A's Zeile, Abstand wird kleiner, verschwindet nach dem Überholen | |
| 4d.2 | Z | ein schnelleres Auto (andere Klasse oder Führende) nähert sich A von hinten, eine Runde voraus | rote Zeile „Überrunder“ direkt unter A's Zeile | |
| 4d.3 | Z | Duell-Panel einschalten (StintView-Fenster → Anzeigen → Duell); A hat Vorder- und Hintermann in der Klasse | eine Zeile: links Hintermann (▼), Abstand, Position von A, Abstand, rechts Vordermann (▲); Abstände wie in der Duell-Zeile des Positions-Panels | |
| 4d.4 | Z | Panel **Relative** einschalten (StintView-Fenster → Anzeigen) und mit iRacings Relative (F3) vergleichen, Mehrklassenrennen | je 5 Autos vor/hinter A in derselben Reihenfolge wie F3, alle Klassen, Klassenbalken in iRacings Klassenfarben; Abstände ± ca. 0,5 s wie F3, vorn grün (+), hinten rot (−); Autos eine Runde zurück blau, eine Runde voraus rot; Pace Car taucht nicht auf | |
| 4d.5a | alle | im Rennen (iRacing ab Rennbeginn offen) nach den ersten Boxenstopps Spalte **Stint** im Positions-Panel und in der Wertung | Zahlen statt „–“ für alle Autos, die seit Rennbeginn gesehen wurden; nach dem Rennen in `recorder.log` nach `[standings] ignored` bzw. `new session` suchen und Philipp schicken | |
| 4d.5b | A | im Rennen: Stint der eigenen Zeile mit Autos auf derselben Runde vergleichen; ein Stopp nur mit Sprit, später einer mit Reifen | eigene Zahl gleich wie bei den anderen (nicht +1); nach Tanken zählt sie weiter, nach Reifenwechsel wieder 1; Sprit-Panel und Anzeigen ohne kurze Aussetzer, im `recorder.log` ggf. `[iracing] blank frame left out` | |
| 4d.6 | alle | StintView-Fenster → Anzeigen → Relative bzw. Wertung aufklappen: eine Spalte abwählen, eine andere am Griff ⠿ an eine andere Stelle ziehen | Panel zeigt die Spalte nicht mehr bzw. an der neuen Stelle, sofort; bleibt nach Neustart | |
| 4d.5 | Z | Panel **Wertung** einschalten, mit iRacings Standings (F1) vergleichen | Klassen in iRacings Reihenfolge (schnellste zuerst), Klassenname in Klassenfarbe; in A's Klasse P1–3 + je 3 um A, sonst P1–3; Rückstand auf den Klassenführenden wie F1 (± 1 s), überrundete „+1 R“; schnellste Runde lila beim Klassenbesten, letzte Runde grün bei persönlicher Bestzeit; Team-Spalte nur im Teamrennen | |
| 4d.3b | Z | A holt über einige Runden auf den Vordermann auf (oder verliert) | Balken füllt sich beim Annähern; unter dem Abstand „Δ Runde“ mit demselben Wert wie in der Spalte Δ Runde des Positions-Panels (grün = A schneller, rot = langsamer) | |
| 4d.4 | Z | ein überrundetes Auto fährt zwischen A und seinem Vordermann (bzw. ein Überrunder zwischen A und Hintermann) | blaues (bzw. rotes) Kärtchen mit der Startnummer unter der Abstandskachel (neben „Δ Runde“) zum Vorder- (bzw. Hinter-)mann, umrandet bei anderer Klasse; verschwindet, sobald es nicht mehr dazwischen ist | |
| 4d.5 | Z | Option „Autos auf anderen Runden dazwischen“ ausschalten | keine Kärtchen mehr | |

### Block 4c – Boxenstopp-Planer (während des Rennens)

| # | Wer | Schritt | Erwartet | Ergebnis |
|---|---|---|---|---|
| 4c.1 | Z | Anzeige **Boxenstopp** vor dem ersten Stopp | „Schätzwerte“; Boxengasse „?“, bis das erste Auto an der Box war, danach Sekundenwert | |
| 4c.2 | A | im Boxen-Menü Sprit/Reifen ändern | Tankmenge, Reifenzahl und Standzeit ändern sich innerhalb 1 s | |
| 4c.3 | Z | kurz vor dem Stopp Rückkehr-Vorhersage notieren (Autos vor/hinter uns), nach dem Stopp vergleichen | gleiche Autos, Abstände ± ca. 2 s | |
| 4c.3a | Z | Boxenstopp-Panel, wenn Überrundete oder Überrundende in der Nähe der Rückkehr sind | vor jeder Zeile die aktuelle Position (P…); Nachzügler-Zeile blau, Zeile eines Autos, das uns überrundet, rot | |
| 4c.3b | alle | recorder-Protokoll nach Sessionstart: Zeile `[pit] SeriesID …` | bei unbekannter Serie SeriesID + Seriennamen an Philipp melden (für die Regelwerk-Tabelle) | |
| 4c.3c | alle | vor dem Rennen: StintView-Fenster → Boxenstopp → **Boxengassen-Zeiten einlesen** | Fortschritt „x von y Dateien“, danach „Fertig: … Durchfahrten auf … Strecken“; zweiter Klick: „Keine neuen Dateien“ | |
| 4c.4 | Z | nach dem ersten eigenen Stopp | oben „gemessen (1 Stopp)“, Tankrate/Reifenzeit plausibel; im recorder-Protokoll `[pit] own stop: …` | |

### Block 4e – Funk (Nachrichten an den Fahrer)

| # | Wer | Schritt | Erwartet | Ergebnis |
|---|---|---|---|---|
| 4e.1 | alle | Panel **Nachrichten** einblenden; Z zusätzlich Panel **Funk** | Z sieht die Knöpfe mit Kürzel; beim Fahrer A ist das Funk-Panel unsichtbar, auch wenn eingeschaltet | |
| 4e.2 | Z | Knopf „Box diese Runde“ klicken | bei allen „Box diese Runde“ groß in Rot mit Z's Namen, nach 10 s verschwunden; iRacing behält beim Klick den Fokus | |
| 4e.3 | Z | Kürzel Strg+Umschalt+3 drücken (während iRacing im Vordergrund ist) | „Push!“ kommt an und ersetzt die vorige Nachricht | |
| 4e.4 | Z | Reiter **Funk**: Text/Farbe ändern, eigene Nachricht hinzufügen, einmalige Nachricht senden | Funk-Panel zeigt sofort die neue Liste; einmalige Nachricht kommt an, steht danach nicht in der Liste | |
| 4e.5 | A | während der Fahrt Strg+Umschalt+1 drücken | keine Nachricht (Kürzel sind beim Fahrer aus), iRacing bekommt die Taste | |
| 4e.6 | Z | während A fährt (gern in VR) drei Nachrichten kurz hintereinander senden | bei A erscheint jede sofort und ersetzt die vorige; 10 s nach der letzten ist das Panel leer; nichts kommt später nach | |

### Block 4f – Stintplaner (vor oder nach dem Rennen, ohne iRacing möglich)

| # | Wer | Schritt | Erwartet | Ergebnis |
|---|---|---|---|---|
| 4f.1 | alle | StintView-Fenster → Reiter **Planer** → **Rundenzeiten einlesen** | Fortschritt „x von y Dateien · n Runden“, danach „Fertig …“; darüber „… Runden auf diesem PC, alle beim Team-Server“ | |
| 4f.2 | alle | ein paar Runden in iRacing fahren (Training reicht) | Zahl der Runden im Reiter **Planer** steigt; im recorder-Protokoll `[laps] 1:58… s, … l` und `[laps] uploaded …` | |
| 4f.3 | H | **Stintplaner öffnen** | Browser öffnet die Planer-Seite, „angemeldet als H“; **Neues Rennen**: Strecke/Auto aus euren Daten wählbar, alle Mitglieder einladen, speichern | |
| 4f.4 | alle | Planer öffnen, beim Rennen Verfügbarkeit ziehen, „Stints am Stück“ einstellen | eigene Zeile änderbar, fremde nicht; andere sehen die Änderung spätestens nach 20 s | |
| 4f.5 | H | **Automatisch planen** | jeder Stint mit Fahrer + Spotter, schnellste zuerst, Grenzen eingehalten; Plan-Zeile im Raster; sonst Meldung, woran es scheitert | |
| 4f.6 | H | einen Fahrer von Hand in einen Stint setzen, in dem er keine Zeit hat; dann **ab hier neu** | Stint rot markiert „Fahrer nicht verfügbar“; „ab hier neu“ behält die Stints davor | |
| 4f.7 | H | Planer-Adresse (`http://<server>:8787/planner/`) in einem anderen Browser ohne Anmeldung öffnen | Hinweis „Bitte über StintView öffnen“, keine Daten sichtbar | |

### Block 5 – Overlay bedienen (5 min)

| # | Wer | Schritt | Erwartet | Ergebnis |
|---|---|---|---|---|
| 5.1g | alle (Triple-Screens) | iRacing mit Overlay am Monitor, Bildrate (z. B. iRacing-Leistungsanzeige) mit und ohne „Anzeigen einblenden“ vergleichen | mit Anzeigen kaum weniger fps als ohne (vor 0.24: nur 60 fps) | |
| 5.1i | alle | Mit Team: alle Panels einblenden, ein Teamkollege fährt (Fahrer-PC sendet); Kopfzeile, Eingaben, Sprit, Reifen, Wetter, Position, Duell, Relative, Wertung, Boxenstopp, Nachrichten ansehen | alle Panels zeigen die Teamdaten wie bisher (seit 0.25 über eine gemeinsame Verbindung der App), Kopfzeile grün „verbunden“, „Zurück zum Auto“ springt auf das Team-Auto | |
| 5.1h | alle | Anzeigen verschieben: ein Panel mit der Maus ziehen, Fertig, StintView neu starten | Panel folgt der Maus flüssig, bleibt nach Neustart an der neuen Stelle; die anderen Panels bleiben, wo sie waren | |
| 5.1b | alle | mit Triple-Screens (oder zweitem Monitor): Anzeigen verschieben, ein Panel auf den linken und eins auf den rechten Monitor ziehen, Fertig, StintView neu starten | Panels lassen sich auf alle Monitore ziehen und bleiben dort; Panels auf dem Hauptmonitor bleiben, wo sie waren | |
| 5.1 | alle | StintView-Fenster → **Anzeigen verschieben** | gelbes Banner im Overlay, Anzeigen lassen sich ziehen, **Fertig** beendet | |
| 5.1c | alle | Anzeigen verschieben, gelben Griff unten rechts an einem Panel ziehen, Fertig | Panel wird größer/kleiner (50–200 %); im StintView-Fenster steht die neue Größe beim Panel; bleibt nach Neustart | |
| 5.1d | alle | StintView-Fenster → Anzeigen → Bearbeiten „Fahren“: nur 2–3 Panels, Hintergrund 50 %; „Zuschauen“ unverändert lassen. Dann ins Auto setzen | im Auto schaltet die Anzeige auf „Fahren“ (wenige Panels, durchsichtiger), nach dem Aussteigen nach ~5 s zurück; „Aktiv: …“ im Fenster stimmt | |
| 5.1e | alle | Bearbeiten „Fahren“ → Anzeigen verschieben (während „Zuschauen“ aktiv ist), ein Panel verschieben, Fertig; danach Strg+Umschalt+P | beim Verschieben erscheint „Fahren“; danach wieder „Zuschauen“ mit alten Positionen; Strg+Umschalt+P zeigt „Fahren“ mit der neuen Position (festgehalten), Menü/Fenster „Automatisch“ schaltet zurück | |
| 5.1f | Z (VR) | Ausgabe „Fahren“ = VR, „Zuschauen“ = Monitor; ein- und aussteigen | im Auto Panels in der Brille (eigene VR-Positionen), draußen am Monitor; VR-Positionen je Konfiguration getrennt | |
| 5.2 | alle | Tastenkürzel zum Verschieben (steht im Fenster, z. B. Strg+Umschalt+O oder Strg+Alt+O bei AMD) | wie 5.1 | |
| 5.2b | alle | Tray-Symbol → **Tastaturkürzel …** | Fenster öffnet mit der Übersicht oben; die Kürzel dort funktionieren (z. B. Verschieben); VR-Gruppe grau, solange VR aus | |
| 5.2c | alle | StintView-Fenster → Anzeigen → **Hintergrund** auf 0 %, dann 100 %; in VR ca. 40 % (Brille auf) | Hintergrund verschwindet/wird deckend, sofort; VR: Panels halbdurchsichtig, Schrift gut lesbar | |
| 5.2c2 | alle | Im Rennen Position, Relative und Wertung einige Minuten am Monitor und in VR beobachten (Überholmanöver, Autos in der Box) | Panels blitzen nicht auf und ändern ihre Größe nicht ständig; nach einer breiteren Zeile wird das Panel erst nach einigen Sekunden wieder schmaler | |
| 5.2d | alle | Panel „Position“ aufklappen: Größe 150 %, Spalten Stint/Flagge abwählen | Panel größer, Spalten verschwinden sofort; auch in VR | |
| 5.2e | alle | Panel „Position“ aufklappen, Spalte „Δ Runde“ am Griff ⠿ nach oben ziehen, dann „iRating“ ans Ende | rote Linie zeigt die Einfügestelle; das Panel zeigt die Spalten sofort in der neuen Reihenfolge, auch nach Neustart und in VR | |
| 5.2e | alle | Ausgabe von Monitor auf VR umschalten und zurück | Panels wandern vom Monitor in die Brille und zurück, nie an beiden Orten | |
| 5.2f | alle | Anzeigen → **Nur wenn iRacing läuft** an, iRacing (Simulator) beenden, später wieder in eine Session gehen; Monitor und VR | ohne Simulator keine Anzeigen, Status „Anzeigen warten auf iRacing“; mit Simulator erscheinen sie binnen Sekunden; 15 s nach Beenden weg; kurze Ladepausen lassen sie stehen | |
| 5.3 | alle | außerhalb des Verschiebe-Modus in iRacing klicken, wo das Overlay liegt | Klicks gehen durch zu iRacing | |
| 5.4 | alle | StintView beenden und neu starten | Anzeigen an der gespeicherten Position | |

### Block 6 – VR (10 min, wer ein SteamVR-Headset hat)

| # | Wer | Schritt | Erwartet | Ergebnis |
|---|---|---|---|---|
| 6.1 | Z (VR) | Ausgabe *VR (SteamVR)*, iRacing in VR, zuschauen | 4 Panels ca. 80 cm vor dir, kein Flackern | |
| 6.2 | Z (VR) | Strg+Umschalt+V und Pfeiltasten / Bild↑↓ / Plus/Minus | ausgewähltes Panel gelb umrandet und verschiebbar; Position bleibt nach Neustart | |
| 6.3 | Z (VR) | bei Gelb (Block 4 wiederholen) | Kopfzeilen-Panel zeigt **GELB VORAUS** und die Kürzel statt Knöpfen; Strg+Umschalt+J/K springen | |
| 6.3b | Z (VR) | Kopf zur Seite drehen, **Strg+Umschalt+R** | aktuelle Blickrichtung wird die Mitte; iRacing-Sicht und StintView-Panels rücken nach vorn | |
| 6.3c | Z (VR) | StintView-Fenster → Anzeigen → **Recenter mit iRacing koppeln** → Taste/Knopf festlegen, den iRacing-Recenter-Knopf (Lenkrad oder Taste) drücken; dann in iRacing Kopf zur Seite drehen und den Knopf drücken | Fenster zeigt „Gekoppelt: …“ mit Gerät und Knopf (auch mit HidHide, wenn StintView.exe dort freigegeben ist); nach dem Druck stehen iRacing-Sicht **und** Panels wieder geradeaus vor dir; iRacing reagiert weiter normal auf den Knopf | |
| 6.4 | A (VR, falls möglich) | selbst in VR fahren | iRacing-Bildrate spürbar unverändert | |
| 6.5 | A (VR) | Konfiguration *Automatisch*, iRacing starten und **sofort** ins Auto steigen (während die VR-Panels noch aufgebaut werden); mehrmals in verschiedenen Sessions | alle Panels der Konfiguration *Fahren* erscheinen, auch Position, Duell und Relative (bis 0.25.1 fehlten sie dann) | |
| 6.6 | Z (VR oder Monitor) | In Discord eine Kamera oder Bildschirmübertragung per Pop-out in ein eigenes Fenster holen; StintView-Fenster → Anzeigen → **Discord-Video** einschalten → **Fenster wählen …** → das Pop-out-Fenster; Zuschneiden oben/unten, bis nur das Video bleibt; dann iRacing davor | Video im Panel, flüssig (bis 15 Bilder/s), auch wenn iRacing das Discord-Fenster verdeckt; Discord-Fenster schließen und neu öffnen → Bild kommt nach wenigen Sekunden wieder; iRacing-Bildrate spürbar unverändert | |

### Block 7 – Robustheit (10 min)

| # | Wer | Schritt | Erwartet | Ergebnis |
|---|---|---|---|---|
| 7.1 | A (fährt) | WLAN/Netzwerk 20 s trennen, dann wieder verbinden | bei Z: „Daten … s alt“ (gelber Punkt); bei A laufen die Anzeigen mit eigenen Daten weiter („Team-Server nicht erreichbar – nur Sessions auf diesem PC“); danach läuft es von selbst weiter | |
| 7.2 | H | StintView beenden und neu starten (Server kurz weg) | alle: *keine Verbindung*; A's Anzeigen zeigen solange A's eigene Daten, bei Z „Nicht im Auto – Team-Server nicht erreichbar“ → nach Neustart automatisch *verbunden*; Overlay zeigt A wieder | |
| 7.2d | Z | A fährt fürs Team, Z steigt in **derselben** Session in ein eigenes Auto (z. B. offenes Training) | Z's Anzeigen zeigen Z's Auto, Kopfzeile „Im Team fährt gerade A – hier dein eigenes Auto“; die anderen sehen weiter A; steigt A aus, übernimmt Z fürs Team und der Hinweis verschwindet; steigt Z aus, wieder A | |
| 7.2c | Z | während A im Rennen fährt, selbst in einer anderen Session fahren (z. B. Test Drive) | Z's Anzeigen zeigen Z's eigene Session („Das Team fährt eine andere Session – hier deine eigene“), die anderen sehen weiter A; nach Verlassen der Test-Session wieder A | |
| 7.2b | Z | auf einem PC ohne Team (Team verlassen oder frische Installation) selbst fahren | Anzeigen zeigen die eigene Session („Ohne Team – nur Sessions auf diesem PC“), Einrichtungsfenster startet im Reiter Team | |
| 7.3 | A | iRacing während der Fahrt beenden | Overlay: nach ~10 s niemand/idle, keine Fehlermeldungen | |
| 7.4 | alle | Task-Manager: CPU/RAM von StintView während der Fahrt | CPU gering (einstelliger %-Bereich), keine wachsenden Speicherwerte | |
| 7.5 | A | iRacing-FPS mit und ohne StintView (FPS-Anzeige in iRacing) | kein spürbarer Unterschied | |

### Block 8 – Update (später, beim nächsten Release)

| # | Wer | Schritt | Erwartet | Ergebnis |
|---|---|---|---|---|
| 8.1 | alle | nach einer neuen Version StintView beenden und starten | Menü zeigt „Update … wird beim Beenden installiert“ | |
| 8.2 | alle | erneut beenden und starten | neue Versionsnummer im Fenster, Team-Zugang und Einstellungen unverändert | |

### Block 8b – Verschlüsselte Verbindung (Update auf 0.26)

| # | Wer | Schritt | Erwartet | Ergebnis |
|---|---|---|---|---|
| 8b.1 | alle | vor dem Update: Reiter **Team** ansehen | *Verbindung: unverschlüsselt – der Team-Server ist noch eine alte Version* (Mitglieder) bzw. *Team-Server auf diesem PC* (H) | |
| 8b.2 | Z | auf 0.26 aktualisieren, **bevor** H aktualisiert hat | weiter *verbunden*, Daten kommen wie vorher an (unverschlüsselt, bis H aktualisiert) | |
| 8b.3 | H | auf 0.26 aktualisieren | `server.log`: „listening … (TLS …), certificate AB:CD:…“; Reiter **Team** zeigt *Zertifikat dieses Servers* | |
| 8b.4 | alle | nach H's Update | ohne Zutun wieder *verbunden*; Reiter **Team**: *Verbindung: verschlüsselt*, *Zertifikat* = derselbe Anfang wie bei H | |
| 8b.5 | Z | eine noch nicht aktualisierte StintView (falls vorhanden) mit H's neuem Server | Status „encrypted connection required – update StintView“, nach Update verbunden | |
| 8b.6 | Z | **Team verlassen** und mit Adresse + Code neu beitreten | sofort *Verbindung: verschlüsselt* | |
| 8b.7 | H | **Stintplaner öffnen** (nur Mitglieder: Adresse im Browser beginnt mit `http://127.0.0.1:`) | Planer-Seite ohne Zertifikatswarnung, angemeldet | |

---

## 5. Zeitplan für die Test-Session (~90 min)

| Zeit | Block |
|---|---|
| 0:00 | Discord, alle in StintView verbunden (Block 1) |
| 0:10 | Block 2 – A fährt, Sprit/Reifen inkl. Boxenstopp |
| 0:30 | Block 3 – Fahrerwechsel A → B |
| 0:45 | Block 4 – Gelb & Kamera-Sprung (A Team-Auto, B Unfall-Auto) |
| 1:05 | Block 5 + 6 – Overlay bedienen, VR |
| 1:20 | Block 7 – Robustheit |
| 1:30 | Kurze Runde: Eindrücke, was fehlt, was stört |

---

## 6. Fehler melden

Pro Auffälligkeit an H (Discord oder Chat):

1. **Test-ID** und **Uhrzeit**
2. Was habt ihr getan, was ist passiert, was war erwartet?
3. **Screenshot** (Win+Umschalt+S) des Overlays / StintView-Fensters
4. Log-Dateien: StintView-Menü → **Protokolle öffnen** → `recorder.log` (jeder) und `server.log` (nur H)

H sammelt alles in der Ergebnistabelle und gibt es zur Auswertung weiter.

### Vorlage

```
Test: 4.3   Uhrzeit: 20:41   Person: Max (Z)
Getan: Bei Gelb auf "Zum Unfall" geklickt
Passiert: Kamera sprang auf ein Auto hinter A
Erwartet: Auto von B vor A
Anhang: screenshot.png, recorder.log
```

---

## 7. Bekannte Grenzen (bitte nicht als Fehler melden)

- **Reifen:** Temperatur und Verschleiß gibt iRacing nur beim Boxenstopp heraus; Oberflächentemperatur und aktueller Druck sind live nicht verfügbar – auch wenn das Dashboard sie zeigt.
- **Ein Auto pro Team:** Fahren zwei Teammitglieder gleichzeitig verschiedene Autos, wird nur das zuerst sendende angezeigt.
- **Kamera-Sprung** nur beim Zuschauer, der dieselbe Session in iRacing schaut; nie beim Fahrer.
- **VR-Panels** sind nicht anklickbar (nur Tastenkürzel).
- **SmartScreen-Warnung** bei der Installation (Programm noch nicht signiert).
- **Zertifikat geändert:** Richtet H den Team-Server neu ein, ohne den Ordner `%APPDATA%\StintView\server` mitzunehmen, melden alle „anderes Zertifikat“ und müssen neu beitreten – so gewollt.

## Pitwall (A31)

Lokaler Richtungsvergleich am 18.12.2026 mit Brands Hatch Grand Prix, TrackID 145, 782 Frames. Im nutzbaren Abschnitt mit 420 Frames über 6,983 s ergaben GPS-Differenzen 192,56 m Ost und 64,18 m Nord. Integration von Geschwindigkeit und YawNorth mit positiven Sinuswerten nach Osten ergibt 193,13 m Ost und 63,78 m Nord. Die alte Darstellung war horizontal gespiegelt. Keine komplette Runde im Ausschnitt. Vollständige Lernfahrt mit mindestens zwei sauberen Runden und Gegnerdaten live weiter offen.

- Ohne Fahrer und Daten aus Anzeigen öffnen, erneut über Tray öffnen. Nur ein Fenster, Wartehinweis. Auf zweiten Monitor ziehen, F11 und Esc, Hoch- und Querformat testen.
- Klassement, Karte und Telemetrie gleichzeitig sichtbar. Bei großer Starterzahl muss das eigene Auto beim Positionswechsel in den sichtbaren Bereich gelangen. Klassenposition, Pedale, Sprit und Fahrername vor und nach Fahrerwechsel mit Overlays vergleichen. Bei Start/Ziel auf Karte und Ring den Übergang von 99 % auf 0 % prüfen.
- Monitor-Overlay ausschalten, VR wählen, Sprache wechseln. Pitwall bleibt aktiv. Bei altem Recorder ohne Kartenpositionen keine erfundenen Gegner. Schließen und erneut öffnen.
- Ohne Cache zunächst Ring, nach zwei passenden Runden Karte. Dreher, Reset, Offtrack und Gelb prüfen. Bei Rückstau eine Kartenmeldung verwerfen und erneute Übertragung nach 60 s prüfen. Fenster neu öffnen und Layout wechseln. Keine Übernahme eines fremden Kurses.

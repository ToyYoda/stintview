# StintView Cloud und Endurance Planner Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Outcast Endurance kann ohne laufenden Teamchef-PC Rennen vorbereiten und vom Handy oder aus StintView verbindlich umplanen.

**Architecture:** Variante B. Cloudflare koordiniert Identitäten, Versionen und das laufende Rennen. Recorder und Browser berechnen Messwerte und Vorschläge lokal, das Teamobjekt prüft jeden Schreibzugriff.

**Tech Stack:** pnpm@9.15.4, TypeScript, Vitest 2, React, Vite, Electron, Cloudflare Workers, Durable Objects mit SQLite, D1, Discord OAuth2, Web Push und optional Workers AI.

**Spec:** [Freigegebener Entwurf vom 17.12.2026](../specs/2026-12-17-endurance-planner-design.md) einschließlich Drive Fair Share und [SPEC A21, A22, A27, A31, A32, §4–5](../../SPEC.md). Vor jedem Teilplan beide lesen.

## Global Constraints

- Nur lokal entwickeln und committen. Kein Push, Tag, Release, externer Dienststart oder Produktivdatenimport ohne Freigabe. Ausschließlich synthetische Konten und isoliertes STINTVIEW_HOME, keine echte Installation oder Firewall ändern.
- Erste Pilotstufe mit **einem** aktiven Telemetrieauto auf der gesamten Plattform. Mehrere Teams, Fahrzeuge und Startslots planbar. Kostenlose Kontingente sind eine zu messende Randbedingung.
- Bestand lokal weiterbetreiben. Cloud nur nach Auswahl. Protokoll v3 am lokalen Server, Cloud unter /api/v1. Kein stiller Wechsel des schreibenden Servers.
- Zeiten als UTC-Millisekunden, Dauern in Sekunden, Zeitfenster [von,bis). Pro Fahrzeug eine verbindliche Planversion, unabhängige Prognoserevision und fortlaufende Ereignisse. Serverzeit für Fristen.
- DE/EN für alle sichtbaren Texte. App-Schlüssel in apps/overlay/src/i18n.ts und apps/overlay/electron/i18n.cjs, Webtexte in apps/planner-web/src/i18n.ts. Recorder liefert Codes. Keine Wettervorhersage.
- Vorhandene uncommittete Pitwall-Arbeit und weitere lokale Änderungen nicht überschreiben oder mitcommitten. Vor Beginn git status --short und git diff --stat aufnehmen. A31-Dateien einschließlich Circuit.tsx müssen für Teilplan 5 verfügbar sein. Keine .superpowers-Sitzungen, Zugangsdaten oder Testprofile ins Git aufnehmen.

## Review Focus

1. Zwei Tabs bestätigen nach Timeout dieselbe Änderung. Nur eine Version und ein Erinnerungsauftrag entstehen (3.4).
2. Standby sendet nach Wiederanlauf verspätete Daten. Kein Quellenwechsel vor Ablauf der Reservierung (2.2).
3. Zweite Ortszeit 02:30 im Herbst. Beide UTC-Instanzen bleiben einzeln auswählbar (3.2).
4. Eine zusätzliche Zielrunde hebt das Minimum von 13 auf 14. Bereits erfüllte Prognosen erneut prüfen (4.2).
5. Verfrühte Box und verspätete Push-Antwort treffen gleichzeitig ein. Die alte Zusage darf niemanden neu einteilen (6.2).

---

## Arbeitsfolge und Dateigrenzen

Sieben abnehmbare Teilpläne in einem Dokument. Reihenfolge 1 → 2 → 3 → 4 → 5 → 6 → 7. Teilplan 3 kann nach 1 ohne Relay getestet werden. 4 benötigt 3, 5 verbindet 2 und 4. 6 und 7 bauen auf 5 auf. Kein Cloud-Deployment als Voraussetzung für die lokalen Abnahmen.

| Ort | Verantwortung |
| --- | --- |
| apps/cloud | Worker, D1-Migrationen, ein Teamobjekt pro teamId, Alarme, Testbindungen. Nur D1 für Identität, Katalog, Trainingsaggregate und Abos. Nur Teamobjekt für Rennzustand, Outbox und Historie. |
| packages/protocol/src/cloud.ts | Versionierte Transporttypen, keine Node- oder React-Importe. |
| packages/planner/src/endurance | Reine Fachlogik, zusätzlich über packages/planner/src/index.ts exportieren. A22-Exporte und Tests erhalten. |
| apps/planner-web | Eigener PWA-Einstieg ohne /local-config der Overlay-Vite-Konfiguration. |
| apps/overlay/src/endurance | Nur Electron-Adapter. Gemeinsame React-Ansichten liegen in packages/planner-ui. |
| apps/recorder, apps/overlay/electron, apps/server | Lokale Messung, Desktop-Verbindung und wiederverwendbare Room-Regeln. |

### Gemeinsame Verträge und Testpraxis

Neue Typen beim jeweils ersten Produzenten definieren. IDs sind opake Strings. In 1.1 Actor = {userId, teamId, memberId, role: 'chief' | 'member'}, Administratorrecht separat über konfigurierte Discord-ID. In 3.1 EntryKey = {teamId,eventId,slotId,carEntryId}. In 3.4 Command = {key: EntryKey, commandId, baseVersion: number, inputRevision: number, action: Action}. Action ist eine diskriminierte Union mit type pro nachfolgendem Schreibvorgang. Snapshot = {key,version,forecastRevision,seq,serverMs,source,updatedMs,plan,forecast,events}. Reply = bestätigter Snapshot oder typisierter Fehler mit aktuellem Stand bei Konflikt. Version, Revision und seq sind nichtnegative Ganzzahlen. Plan enthält stabile Stint-IDs, Fahrer- und Spotter-ID oder ausdrücklich offene Rollen. Forecast hält Zeitpunkte und Grundlage je Stint. Events sind geordnete Ist-Daten. Keine Identitätsannahme aus Namen.

Jeder Testpfad liegt im vorhandenen vitest.config.ts-Suchmuster. Testausschnitte sind Testkörper. Benannte Fixtures mit den angegebenen Werten im jeweiligen Test anlegen, Uhr, IDs und Netzwerk injizieren. Imports und test(...) ergänzen. Gemeinsame Fixtures erst bei zweiter Verwendung extrahieren. Bei neuen Paketen zuerst Manifest und Typecheck-Skript im Stil von packages/planner anlegen, pnpm-lock.yaml nur bei Abhängigkeitsänderung. Bei Worker-Tests lokale Bindungen mit isoliertem Speicher und simuliertem OAuth/Push/AI verwenden. Tests dürfen niemals einen externen Dienst kontaktieren.

Jede Aufgabe enthält einen lokalen Commit. Nur die benannten Dateien und tatsächlich benötigte Exporte, Übersetzungen, Paketdateien und Dokumentationsänderungen dieser Aufgabe vormerken. Bei geteilten Dateien git add -p, vor jedem Commit git diff --cached --check und git diff --cached --stat prüfen. Bei sichtbaren Funktionen ANLEITUNG.md, INSTALL.md und docs/TESTPLAN.md im selben Schritt ergänzen, bei Architektur oder Protokoll docs/SPEC.md. Nach jedem Teilplan vom Root pnpm test, pnpm -r typecheck und node site/build.mjs ausführen. Ab 3 zusätzlich pnpm --filter @stintview/planner-web build. Nur bei Exitcode 0 und bestandener Teilabnahme fortfahren. Fehler des Ausgangsstands getrennt dokumentieren.

**Vertragsdetails.** Die API verwendet GET /api/v1/teams/:teamId/snapshot mit EntryKey als Query, POST /api/v1/teams/:teamId/commands mit Command und GET /api/v1/teams/:teamId/stream für WebSockets. Die Route bestimmt das Objekt, der Actor kommt stets aus der Session. HTTP 401 bei fehlender Anmeldung, 403 bei fehlendem Recht, 409 für veraltete Version, 422 für Regelverletzungen. Planaktionen ab 3.4 über dispatch führen, auch wenn frühere Tests die Logik direkt aufrufen. Typen für reine Rechenfunktionen gehören nach packages/planner/src/endurance/types.ts ab 3.1. Cloud-Transporte bilden die Domänendaten als serialisierbare DTOs ab. Keine zyklischen Workspace-Abhängigkeiten. Gemeinsame Komponenten erhalten Übersetzungsfunktion und Daten als Props.

**Ausgangslage vor Ausführung.** Am 17.12. lag A31 teilweise unversioniert im Arbeitsbaum. Ein frischer Checkout kann diese Dateien noch nicht enthalten. Vor Umsetzung die benötigte Basis mit dem aktuellen Branch abgleichen. Der lokale Browser-Entwurf liefert keine Produktivbausteine. Die akzeptierten Interaktionen sind im Entwurf und hier festgehalten. Bei noch fehlendem UI-Einstieg in einer frühen Aufgabe ihren Kern direkt im lokalen Test ausführen.

### Übergaben zwischen den Teilplänen

- 1.1–1.3 nutzen eine minimale lokale HTML-Antwort für Login und Gerätezusage, bis 3.3 die Weboberfläche liefert. Gerätecode an den pollenden Client binden. Ein widerrufenes Gerät darf keine weiteren Frames schreiben.
- 2.2 arbeitet zunächst mit einer konfigurierten Pilot-ID und dem normalen Raum ohne Planner. Bei der Bindung in 5.1 ersetzt die verifizierte Renninstanz diese ID. Kein zweiter paralleler Schreiber. Die vorläufige Pilot-ID darf nicht vom Client frei bestimmt werden.
- 3.4 startet mit einem leeren Plan. 4.1 ergänzt Forecast.starts als UTC-Millisekunden je Stint, 4.4 ergänzt die Planaktionen und 5.1 die Ist-Ereignisse. 3.4 testet eine synthetische Outbox-Nachricht, 6.1 ersetzt die Testregel durch schedule. In 5.1 bietet der lokale Rechenkern auch ohne Browser die einfache Fortschreibung im Teamobjekt. Änderungen der Prognose lösen allein keine teure Suche aus.
- 5.2 ergänzt Export und Löschung um das Fahrer- und Spotterprotokoll. Prüfen, dass ein Kontolöschlauf die Zeiten erhält und sämtliche Namensreferenzen auch in alten Snapshots entfernt. 6.2 bearbeitet Anfragen zuerst per Postfachansicht. 6.3 ergänzt die Zustellung.
- 7.1 und 7.2 zeigen nur bei gekoppelten Rennen automatisch Vorschläge. Der manuelle Planner kann den Vergleich aus dem letzten bestätigten Stand aufrufen. Candidate enthält insbesondere version, inputRevision, plan, reason und netSeconds. KI-Ausfall darf weder die Version noch die Kandidaten ändern.

## Teilplan 1 – Identität und Teamzugang

**Abnahme.** Mit zwei lokalen Discord-Fixtures Team anlegen, Link rotieren und ein gekoppeltes Gerät sperren. Der zweite Mandant bleibt isoliert.

### Aufgabe 1.1 – Geschlossene Anmeldung

**Dateien**
- Neu `apps/cloud/src/auth.ts`, `apps/cloud/src/index.ts`, `apps/cloud/src/env.ts`, `apps/cloud/migrations/0001_identity.sql`, `apps/cloud/wrangler.jsonc`, `apps/cloud/package.json`, `apps/cloud/tsconfig.json`, `apps/cloud/.gitignore`
- Ändern `pnpm-lock.yaml`
- Test `apps/cloud/src/auth.test.ts`

**Schnittstellen**
- Verwendet Request, Env mit DB, ADMIN_DISCORD_ID und Secret-Bindings
- Liefert `authenticate(request: Request, env: Env): Promise<Actor | null>, fetch(request: Request, env: Env): Promise<Response>`

- [ ] **1.** Test `oauthState` mit diesen Erwartungen schreiben.

```ts
expect(await callback(wrongState)).toBe(400)
expect(await callback(validState)).toBe(302)
expect(await callback(validState)).toBe(400)
expect(await createTeam(nonAdmin)).toBe(403)
```

- [ ] **2.** `pnpm exec vitest run apps/cloud/src/auth.test.ts` ausführen. Rot wegen fehlender Funktion oder verletzter Erwartung, nicht wegen der Umgebung.
- [ ] **3.** Worker lokal mit Wrangler und Miniflare im Paket aufsetzen. Login und Callback unter /api/v1/auth/discord, identify, einmaliger state, fester Redirect. Identität vor Mitgliedschaft getrennt prüfen. Session-ID gehasht, Cookie Secure/HttpOnly/SameSite, Origin und CSRF für Schreibzugriffe. Team-Anlage ausschließlich durch konfigurierte ID. Testdatenbank bei jedem Test neu migrieren. Lokale Entwicklungsbindung ohne Cloud-Login, Health-Route GET /api/v1/health liefert 200. Secrets und .wrangler unter apps/cloud ignorieren.
- [ ] **4.** `pnpm exec vitest run apps/cloud/src/auth.test.ts` erneut ausführen. Alle Fälle grün.
- [ ] **5.** Nur den geprüften Aufgabenumfang lokal committen mit `git commit -m "A32 1.1 – Geschlossene Anmeldung"`.

### Aufgabe 1.2 – Einladung und Zugriffsentzug

**Dateien**
- Neu `apps/cloud/src/members.ts`, `apps/cloud/src/team-object.ts`, `apps/cloud/migrations/0002_members.sql`, `packages/protocol/src/cloud.ts`
- Ändern `apps/cloud/src/index.ts`, `apps/cloud/wrangler.jsonc`, `packages/protocol/src/index.ts`
- Test `apps/cloud/src/members.test.ts`

**Schnittstellen**
- Verwendet 1.1 authenticate und Discord-Identität
- Liefert `join(userId: string, code: string): Promise<Actor>, authorize(actor: Actor, teamId: string): Promise<boolean>, revoke(actor: Actor, memberId: string): Promise<void>`

- [ ] **1.** Test `isolatedTeams` mit diesen Erwartungen schreiben.

```ts
expect(await authorize(anna, otherTeam)).toBe(false)
await revoke(chief, anna.memberId)
expect(await authorize(anna, anna.teamId)).toBe(false)
await expect(join(anna.userId, oldCode)).rejects.toThrow()
```

- [ ] **2.** `pnpm exec vitest run apps/cloud/src/members.test.ts` ausführen. Rot wegen fehlender Funktion oder verletzter Erwartung, nicht wegen der Umgebung.
- [ ] **3.** D1 mit eindeutiger Mitgliedschaft je Team und Benutzer, Rollen, Sperrliste und Hash rotierbarer Einladungen. Linkfragment erst nach expliziter Bestätigung per POST übertragen. Nur Admin darf einladen und entfernen. Teamobjekt für Team-ID binden. Entzug beendet Live-Sockets und Abos, auch bei erneutem Login. Zugriff bei unvollständiger Entzugssynchronisation verweigern.
- [ ] **4.** `pnpm exec vitest run apps/cloud/src/members.test.ts` erneut ausführen. Alle Fälle grün.
- [ ] **5.** Nur den geprüften Aufgabenumfang lokal committen mit `git commit -m "A32 1.2 – Einladung und Zugriffsentzug"`.

### Aufgabe 1.3 – Desktop koppeln und entkoppeln

**Dateien**
- Neu `apps/cloud/src/devices.ts`, `apps/cloud/migrations/0003_devices.sql`, `apps/overlay/electron/cloud-auth.cjs`
- Ändern `apps/cloud/src/index.ts`, `apps/overlay/electron/app.cjs`, `apps/overlay/electron/preload.cjs`
- Test `apps/overlay/electron/cloud-auth.test.mjs`

**Schnittstellen**
- Verwendet 1.2 Mitgliedschaft und OS-Speicheradapter
- Liefert `beginPair(): Promise<{url:string,deviceCode:string}>, finishPair(deviceCode:string): Promise<boolean>, unlink(): Promise<void>`

- [ ] **1.** Test `pairOnce` mit diesen Erwartungen schreiben.

```ts
expect(await finishPair(code)).toBe(true)
expect(await finishPair(code)).toBe(false)
expect(await finishPair(expiredCode)).toBe(false)
expect(await readRendererState()).not.toHaveProperty("token")
```

- [ ] **2.** `pnpm exec vitest run apps/overlay/electron/cloud-auth.test.mjs` ausführen. Rot wegen fehlender Funktion oder verletzter Erwartung, nicht wegen der Umgebung.
- [ ] **3.** Zwei Minuten gültige Einmal-Kopplung im Systembrowser, Gerätesecret nur im Main-Prozess via Electron safeStorage, keine Ausgabe in Logs oder URLs. Bei fehlender Verschlüsselung abbrechen. Gerätewiderruf unabhängig vom Browser testen.
- [ ] **4.** `pnpm exec vitest run apps/overlay/electron/cloud-auth.test.mjs` erneut ausführen. Alle Fälle grün.
- [ ] **5.** Nur den geprüften Aufgabenumfang lokal committen mit `git commit -m "A32 1.3 – Desktop koppeln und entkoppeln"`.

### Aufgabe 1.4 – Export und Löschung

**Dateien**
- Neu `apps/cloud/src/privacy.ts`, `apps/cloud/migrations/0004_cleanup.sql`
- Ändern `apps/cloud/src/index.ts`, `apps/cloud/src/members.ts`
- Test `apps/cloud/src/privacy.test.ts`

**Schnittstellen**
- Verwendet 1.2 Actor und Teamobjekt, 1.3 Geräte
- Liefert `exportData(actor:Actor, scope:"self"|"team"):Promise<Uint8Array>, erase(userId:string):Promise<void>`

- [ ] **1.** Test `retryDeletion` mit diesen Erwartungen schreiben.

```ts
await expect(exportData(member,"team")).rejects.toThrow()
await erase(userId)
await erase(userId)
expect(await personalLinks(userId)).toEqual([])
```

- [ ] **2.** `pnpm exec vitest run apps/cloud/src/privacy.test.ts` ausführen. Rot wegen fehlender Funktion oder verletzter Erwartung, nicht wegen der Umgebung.
- [ ] **3.** Team-Export nur für Chef, ohne Kontokennungen und Secrets. Personenreferenzen separat auflösen. Austritt und Löschung unterscheiden. Wiederholbare Aufträge je Team mit Quittung und simuliertem Teilausfall. Tabellen späterer Aufgaben in diese Tests aufnehmen. Vor echtem Pilot Aufbewahrung und Export klären.
- [ ] **4.** `pnpm exec vitest run apps/cloud/src/privacy.test.ts` erneut ausführen. Alle Fälle grün.
- [ ] **5.** Nur den geprüften Aufgabenumfang lokal committen mit `git commit -m "A32 1.4 – Export und Löschung"`.

## Teilplan 2 – StintView-Relay

**Abnahme.** Ein synthetischer Fahrer und zwei Zuschauer erhalten denselben Snapshot. Ein zweites Fahrzeug darf den Pilotstream nicht übernehmen. A21 und A27 bleiben grün.

### Aufgabe 2.1 – Room-Kern und v3-Transport

**Dateien**
- Neu `packages/relay-core/src/index.ts`, `packages/relay-core/package.json`, `packages/relay-core/tsconfig.json`
- Ändern `apps/server/src/room.ts`, `apps/server/package.json`, `packages/protocol/src/cloud.ts`
- Test `packages/relay-core/src/frame.test.ts`

**Schnittstellen**
- Verwendet MessagePack pack/unpack, Peer, Room und Telemetry aus dem Bestand
- Liefert `Room mit unveränderter öffentlicher API, batch(samples:readonly {ms:number,data:Telemetry}[]):CloudFrame[]`

- [ ] **1.** Test `batchOneSecond` mit diesen Erwartungen schreiben.

```ts
expect(frames.length).toBeLessThanOrEqual(10)
expect(decodedInputs).toHaveLength(30)
expect(repeatedMaps).toHaveLength(0)
```

- [ ] **2.** `pnpm exec vitest run packages/relay-core/src/frame.test.ts` ausführen. Rot wegen fehlender Funktion oder verletzter Erwartung, nicht wegen der Umgebung.
- [ ] **3.** Reine Room-Logik verschieben, am alten Pfad reexportieren. CloudFrame mit Version 1, sourceId, epoch, seq, sessionId und v3-Payloads. 100-ms-Sammelfenster, unveränderte Karten und Wertungen unterdrücken. Eingaben in Reihenfolge behalten. Zusätzlich bestehenden room.test.ts ausführen.
- [ ] **4.** `pnpm exec vitest run packages/relay-core/src/frame.test.ts` erneut ausführen. Alle Fälle grün.
- [ ] **5.** Nur den geprüften Aufgabenumfang lokal committen mit `git commit -m "A32 2.1 – Room-Kern und v3-Transport"`.

### Aufgabe 2.2 – Cloud-Raum und Wiederanlauf

**Dateien**
- Neu `apps/cloud/src/relay.ts`, `apps/cloud/src/pilot.ts`
- Ändern `apps/cloud/src/team-object.ts`, `apps/cloud/src/index.ts`, `apps/cloud/package.json`
- Test `apps/cloud/src/relay.test.ts`

**Schnittstellen**
- Verwendet 2.1 Room und CloudFrame, 1.2 authorize
- Liefert `claim(actor:Actor, sourceId:string, sessionId:string, nowMs:number):"active"|"standby", receive(frame:CloudFrame):void`

- [ ] **1.** Test `staleAfterWake` mit diesen Erwartungen schreiben.

```ts
expect(claim(b,"b",same,t+9999)).toBe("standby")
expect(claim(b,"b",same,t+10001)).toBe("active")
expect(claim(c,"c",other,t+20000)).toBe("standby")
expect(acceptedOldEpoch).toBe(false)
```

- [ ] **2.** `pnpm exec vitest run apps/cloud/src/relay.test.ts` ausführen. Rot wegen fehlender Funktion oder verletzter Erwartung, nicht wegen der Umgebung.
- [ ] **3.** Für Pilot genau eine konfigurierte Kombination Team und Fahrzeug für Telemetrie erlauben. Andere Autos nur planen. Hibernation-WebSocket wiederanbinden, Reservierung und Generation rekonstruieren, bei unsicherer Quelle erneut anfordern. §4 mit 10 s, 5 min, 2 s Retry, 3 s Recorder-Entprellung, Sessionwechsel, Fuel-/Tyre-Merge, Snapshot, Nachrichten und Legacy-Standby testen.
- [ ] **4.** `pnpm exec vitest run apps/cloud/src/relay.test.ts` erneut ausführen. Alle Fälle grün.
- [ ] **5.** Nur den geprüften Aufgabenumfang lokal committen mit `git commit -m "A32 2.2 – Cloud-Raum und Wiederanlauf"`.

### Aufgabe 2.3 – Ein Desktop-Kanal und lokaler Rückfall

**Dateien**
- Neu `apps/overlay/electron/cloud-link.cjs`, `apps/recorder/src/cloud-bridge.ts`
- Ändern `apps/overlay/electron/app.cjs`, `apps/overlay/electron/feed.cjs`, `apps/overlay/electron/config.cjs`, `apps/overlay/src/setup/SetupPage.tsx`, `apps/recorder/src/recorder.ts`, `apps/recorder/src/connection.ts`, `apps/overlay/scripts/bundle.mjs`
- Test `apps/overlay/electron/cloud-link.test.mjs`

**Schnittstellen**
- Verwendet 1.3 Geräteanmeldung, 2.2 Claim und Frame
- Liefert `connectCloud(teamId:string):Promise<() => void>, publishLocal(message:Telemetry):void`

- [ ] **1.** Test `singleSocket` mit diesen Erwartungen schreiben.

```ts
expect(openSockets).toBe(1)
expect(localBeforeAck).toBe(true)
expect(cloudCallsInLocalMode).toBe(0)
```

- [ ] **2.** `pnpm exec vitest run apps/overlay/electron/cloud-link.test.mjs` ausführen. Rot wegen fehlender Funktion oder verletzter Erwartung, nicht wegen der Umgebung.
- [ ] **3.** Main hält den Kanal auch ohne offene Panels solange Recorder aktiv ist. Claim, Standby, Kamera, Nachrichten und Telemetrie über vorhandene Prozessgrenze vermitteln. Cloud-Modus verhindert parallelen Recorder-Upload. Lokale Verbindungen über server-link.ts und Zertifikatsprüfung unverändert. Setup-Auswahl und Geräteabmeldung ohne Änderung des echten Profils.
- [ ] **4.** `pnpm exec vitest run apps/overlay/electron/cloud-link.test.mjs` erneut ausführen. Alle Fälle grün.
- [ ] **5.** Nur den geprüften Aufgabenumfang lokal committen mit `git commit -m "A32 2.3 – Ein Desktop-Kanal und lokaler Rückfall"`.

### Aufgabe 2.4 – Lastprobe und Degradierung

**Dateien**
- Neu `apps/cloud/src/budget.ts`, `apps/cloud/src/dev/race-load.ts`
- Ändern `apps/cloud/src/relay.ts`, `apps/overlay/electron/cloud-link.cjs`
- Test `apps/cloud/src/budget.test.ts`

**Schnittstellen**
- Verwendet 2.1 Frame-Zähler und 2.2 Relay
- Liefert `budget(inbound:number, activeSeconds:number):{requests:number,gbSeconds:number}, tier(usage:number):"full"|"reduced"|"control"`

- [ ] **1.** Test `oneDay` mit diesen Erwartungen schreiben.

```ts
expect(budget(864000,86400).requests).toBe(43200)
expect(tier(.85)).toBe("reduced")
expect(tier(.95)).toBe("control")
```

- [ ] **2.** `pnpm exec vitest run apps/cloud/src/budget.test.ts` ausführen. Rot wegen fehlender Funktion oder verletzter Erwartung, nicht wegen der Umgebung.
- [ ] **3.** Bei 80 % zuerst Eingaberate halbieren, bei 95 % Cloud-Eingaben pausieren. Maximalen Anteil aller Kontingente verwenden. Keine Schreibvorgänge pro Paket. Mit pnpm exec tsx apps/cloud/src/dev/race-load.ts --hours 24 lokal simulieren. Bericht enthält Pakete, Alarme, Writes, CPU, Latenz, Wiederanlauf und Ausfälle. Hochrechnung und späteren echten Ganztagstest trennen.
- [ ] **4.** `pnpm exec vitest run apps/cloud/src/budget.test.ts` erneut ausführen. Alle Fälle grün.
- [ ] **5.** Nur den geprüften Aufgabenumfang lokal committen mit `git commit -m "A32 2.4 – Lastprobe und Degradierung"`.

## Teilplan 3 – Kalender und Verfügbarkeit

**Abnahme.** NEC und zwei Slots anlegen. Ein Mitglied meldet zwei Zeitfenster. Reload und paralleler Tab zeigen denselben Stand.

### Aufgabe 3.1 – Kalender und Rennkopien

**Dateien**
- Neu `apps/cloud/src/catalog.ts`, `apps/cloud/migrations/0005_catalog.sql`, `packages/planner/src/endurance/events.ts`
- Ändern `apps/cloud/src/index.ts`, `apps/cloud/src/team-object.ts`, `packages/planner/src/index.ts`
- Test `apps/cloud/src/catalog.test.ts`

**Schnittstellen**
- Verwendet 1.2 Actor, geprüfte Importzeilen mit Quelle, externer ID, Saison, Serien-ID, Layout, Start, Dauer, Klassen und Regeln
- Liefert `eligible(row:CatalogRow):boolean, copyRace(actor:Actor, slotId:string, carEntryId:string):Promise<EntryKey>`

- [ ] **1.** Test `calendarFilter` mit diesen Erwartungen schreiben.

```ts
expect(rows.filter(eligible).map(x=>x.id)).toEqual(["6h","nec4","gtSat"])
expect(afterSecondImport).toHaveLength(3)
expect(plannedStartAfterCorrection).toBe(originalStart)
```

- [ ] **2.** `pnpm exec vitest run apps/cloud/src/catalog.test.ts` ausführen. Rot wegen fehlender Funktion oder verletzter Erwartung, nicht wegen der Umgebung.
- [ ] **3.** Mindestens 21600 s oder NEC oder GT Endurance by Simucube am Samstag des offiziellen Zeitplans. Kürzeren Sonntagslauf ausschließen. JSON-Import mit Vorschau, stabilem Quellschlüssel und Korrekturdiff. Nur Admin veröffentlicht Katalog. Teamchef wählt Slots, erstes Fahrzeug implizit, weitere explizit. Keine ungeprüfte API-Abhängigkeit.
- [ ] **4.** `pnpm exec vitest run apps/cloud/src/catalog.test.ts` erneut ausführen. Alle Fälle grün.
- [ ] **5.** Nur den geprüften Aufgabenumfang lokal committen mit `git commit -m "A32 3.1 – Kalender und Rennkopien"`.

### Aufgabe 3.2 – Zeitfenster und Fahrzeugzuordnung

**Dateien**
- Neu `packages/planner/src/endurance/availability.ts`, `apps/cloud/src/entries.ts`
- Ändern `apps/cloud/src/team-object.ts`, `packages/planner/src/index.ts`
- Test `packages/planner/src/endurance/availability.test.ts`

**Schnittstellen**
- Verwendet 3.1 EntryKey, A22 Interval
- Liefert `mergeWindows(input:readonly Interval[]):Interval[], covers(windows:Interval[],from:number,to:number):boolean, assign(actor:Actor,key:EntryKey,memberId:string):Promise<void>`

- [ ] **1.** Test `dstIntervals` mit diesen Erwartungen schreiben.

```ts
expect(mergeWindows([[1,2],[2,4],[8,9]])).toEqual([[1,4],[8,9]])
expect(Date.parse("2026-10-25T02:30+01:00")-Date.parse("2026-10-25T02:30+02:00")).toBe(3600000)
expect(covers([],1,2)).toBe(false)
```

- [ ] **2.** `pnpm exec vitest run packages/planner/src/endurance/availability.test.ts` ausführen. Rot wegen fehlender Funktion oder verletzter Erwartung, nicht wegen der Umgebung.
- [ ] **3.** Selbstanmeldung pro Slot, mehrere Fenster mit lokalem Datum und Offset. Ungültige Uhrzeiten ablehnen. In der UI beide 02:30 anbieten. Profile vorbelegen, pro Rennen maxDrive und maxActive als positive ganze Zahlen. Chef ordnet Mitglieder manuell zu. Fremdbelegung samt 20 Minuten Vorbereitung je Team prüfen.
- [ ] **4.** `pnpm exec vitest run packages/planner/src/endurance/availability.test.ts` erneut ausführen. Alle Fälle grün.
- [ ] **5.** Nur den geprüften Aufgabenumfang lokal committen mit `git commit -m "A32 3.2 – Zeitfenster und Fahrzeugzuordnung"`.

### Aufgabe 3.3 – Web-Einstieg und Anmeldung zum Rennen

**Dateien**
- Neu `apps/planner-web/package.json`, `apps/planner-web/tsconfig.json`, `apps/planner-web/index.html`, `apps/planner-web/vite.config.ts`, `apps/planner-web/src/main.tsx`, `apps/planner-web/src/api.ts`, `apps/planner-web/src/i18n.ts`, `apps/planner-web/src/Calendar.tsx`, `apps/planner-web/src/Availability.tsx`, `apps/planner-web/src/app.css`
- Ändern `apps/cloud/wrangler.jsonc`, `apps/cloud/src/index.ts`
- Test `apps/planner-web/src/calendar.test.ts`

**Schnittstellen**
- Verwendet 1.1–1.2 Login und Join, 3.1–3.2 Kalender und Zuordnung
- Liefert `loadCalendar():Promise<CatalogRow[]>, saveWindows(key:EntryKey,windows:Interval[],maxDrive:number,maxActive:number):Promise<void>`

- [ ] **1.** Test `mobileSignUp` mit diesen Erwartungen schreiben.

```ts
expect(await readWindowsAfterReload()).toHaveLength(2)
expect(buttonsForMember).not.toContain("Fahrzeug hinzufügen")
```

- [ ] **2.** `pnpm exec vitest run apps/planner-web/src/calendar.test.ts` ausführen. Rot wegen fehlender Funktion oder verletzter Erwartung, nicht wegen der Umgebung.
- [ ] **3.** Vite-App mit separatem Build und Worker-Assets, keinerlei /local-config. Login, Einladungsannahme, Admin-Teamverwaltung, Katalogimport, Slotwahl und Personenlimits über Worker-Routen. UI-Tests mit React DOM und jsdom. DE/EN prüfen. Schmale Ansicht mit zwei Fenstern über Mitternacht und Löschmöglichkeit testen.
- [ ] **4.** `pnpm exec vitest run apps/planner-web/src/calendar.test.ts` erneut ausführen. Alle Fälle grün.
- [ ] **5.** Nur den geprüften Aufgabenumfang lokal committen mit `git commit -m "A32 3.3 – Web-Einstieg und Anmeldung zum Rennen"`.

### Aufgabe 3.4 – Versionierte Änderungen und Wiederholung

**Dateien**
- Neu `apps/cloud/src/commands.ts`, `apps/cloud/src/team-schema.ts`, `apps/planner-web/src/sync.ts`
- Ändern `apps/cloud/src/entries.ts`, `apps/cloud/src/team-object.ts`, `apps/planner-web/src/api.ts`, `packages/protocol/src/cloud.ts`
- Test `apps/cloud/src/commands.test.ts`

**Schnittstellen**
- Verwendet 1.2 Teamobjekt, 3.2 Zuordnungen, gemeinsame Verträge
- Liefert `dispatch(actor:Actor,command:Command):Promise<Reply>, snapshot(key:EntryKey):Promise<Snapshot>`

- [ ] **1.** Test `concurrentConfirm` mit diesen Erwartungen schreiben.

```ts
expect([first.version,retry.version]).toEqual([2,2])
expect(enqueued).toHaveLength(1)
expect(otherTab.error).toBe("conflict")
expect(await readAfterRestart()).toMatchObject({version:2})
```

- [ ] **2.** `pnpm exec vitest run apps/cloud/src/commands.test.ts` ausführen. Rot wegen fehlender Funktion oder verletzter Erwartung, nicht wegen der Umgebung.
- [ ] **3.** Team-SQLite initialisieren. Berechtigung vor Deduplizierung, commandId pro Akteur und Renninstanz mit Payload-Hash. In einer synchronen Transaktion Version, Eingabestand, Zeitfenster und Fremdbelegung prüfen, Änderung, Event, Antwort und Outbox speichern. Broadcast danach. Bei seq-Lücke Snapshot, offline Stand mit Alter und Schreibsperre. Ansichten aus 3.3 anbinden. Fixture beginnt bei Version 1 mit einem fälligen Block. Retry identisch, anderer Tab mit neuer commandId und alter Basisversion.
- [ ] **4.** `pnpm exec vitest run apps/cloud/src/commands.test.ts` erneut ausführen. Alle Fälle grün.
- [ ] **5.** Nur den geprüften Aufgabenumfang lokal committen mit `git commit -m "A32 3.4 – Versionierte Änderungen und Wiederholung"`.

## Teilplan 4 – Stintplanung

**Abnahme.** Ein 24-h-Test mit sechs Personen liefert entweder einen geprüften Plan oder konkret markierte Lücken. Fahrerwechsel per Tap und Drag verschiebt Folgestints. Finalisierung sperrt die Bearbeitung.

### Aufgabe 4.1 – Fahrerwerte und Zeitrechnung

**Dateien**
- Neu `packages/planner/src/endurance/forecast.ts`, `apps/cloud/src/training.ts`, `apps/cloud/migrations/0006_training.sql`, `apps/recorder/src/cloud-stats.ts`
- Ändern `packages/planner/src/index.ts`, `apps/recorder/src/recorder.ts`, `apps/cloud/src/index.ts`, `apps/cloud/src/privacy.ts`
- Test `packages/planner/src/endurance/forecast.test.ts`

**Schnittstellen**
- Verwendet lapStats(laps,track,car), A16 Servicemodell, 3.4 Snapshot
- Liefert `estimate(input:EstimateInput):Estimate, forecast(plan:Plan,input:RaceInput):Forecast`

- [ ] **1.** Test `variableStints` mit diesen Erwartungen schreiben.

```ts
expect(estimate({ ...base, usableLitres:100,reserve:1,litresPerLap:3.4 }).laps).toBe(29)
expect(second.startMs-first.startMs).toBe(29*141.35*1000)
expect(stopsCharged).toBe(stints.length-1)
```

- [ ] **2.** `pnpm exec vitest run packages/planner/src/endurance/forecast.test.ts` ausführen. Rot wegen fehlender Funktion oder verletzter Erwartung, nicht wegen der Umgebung.
- [ ] **3.** RaceInput bündelt Start, Dauer, Layout, Teilnehmer, Regeln, Messwerte, Ist-Grenze und feste Dienste. Fixwerte, Live, A22-Training, Teammedian, manuelle Dauer. Nullverbrauch ignorieren. Nur neue freigegebene Aggregate mit Quelle, Größe und Alter senden. .ibt lokal deduplizieren. Sekunden ohne Minutenschnitt, Tanklimit einmal, Service vor Folgestint, Ein-/Ausfahrt und letzte Runde testen. Export und Löschtests aus 1.4 um Aggregate erweitern. Keine neue Sammlung ohne Opt-in.
- [ ] **4.** `pnpm exec vitest run packages/planner/src/endurance/forecast.test.ts` erneut ausführen. Alle Fälle grün.
- [ ] **5.** Nur den geprüften Aufgabenumfang lokal committen mit `git commit -m "A32 4.1 – Fahrerwerte und Zeitrechnung"`.

### Aufgabe 4.2 – Drive Fair Share und Einsatzregeln

**Dateien**
- Neu `packages/planner/src/endurance/rules.ts`
- Ändern `packages/planner/src/index.ts`
- Test `packages/planner/src/endurance/rules.test.ts`

**Schnittstellen**
- Verwendet 4.1 RaceInput und Forecast, 3.2 covers
- Liefert `fairShare(teamLaps:number,drivers:number):number, validate(plan:Plan,input:RaceInput):Violation[]`

- [ ] **1.** Test `fairShareBoundary` mit diesen Erwartungen schreiben.

```ts
expect([100,104,105].map(n=>fairShare(n,2))).toEqual([13,13,14])
expect(()=>fairShare(100,0)).toThrow()
expect(violations105).toContain("fair-share")
expect(validate(doubleBooked,input).map(v=>v.code)).toContain("overlap")
```

- [ ] **2.** `pnpm exec vitest run packages/planner/src/endurance/rules.test.ts` ausführen. Rot wegen fehlender Funktion oder verletzter Erwartung, nicht wegen der Umgebung.
- [ ] **3.** Nur bei einschlägiger Regel Math.ceil(teamLaps / (4 * drivers)). Bestätigte iRacing-Liste inklusive gemeldeter Reserve, ohne Crew. Vorläufige Liste markieren. Ist-Runden plus geplante Runden, verbleibende Pflicht und unbekannte Zuordnung getrennt. Zusätzlich Fahrer ≠ Spotter, beide verfügbar, maxDrive, maxActive, ganzer freier Stint, kein zusätzlicher Mindestabstand, keine Doppelbuchung. Fälle F–S–F, F–F–S–S, fehlende 20 Minuten und ungeprüfte Regeln testen.
- [ ] **4.** `pnpm exec vitest run packages/planner/src/endurance/rules.test.ts` erneut ausführen. Alle Fälle grün.
- [ ] **5.** Nur den geprüften Aufgabenumfang lokal committen mit `git commit -m "A32 4.2 – Drive Fair Share und Einsatzregeln"`.

### Aufgabe 4.3 – Gemeinsame Fahrer- und Spottersuche

**Dateien**
- Neu `packages/planner/src/endurance/solve.ts`, `apps/planner-web/src/solver.worker.ts`
- Ändern `packages/planner/src/index.ts`
- Test `packages/planner/src/endurance/solve.test.ts`

**Schnittstellen**
- Verwendet 4.1 forecast, 4.2 validate
- Liefert `score(plan:Plan,input:RaceInput):number[], solve(input:RaceInput,budgetMs:number):SolveResult`

- [ ] **1.** Test `restFirst` mit diesen Erwartungen schreiben.

```ts
expect(score(best,input)).toEqual(exhaustiveBestScore)
expect(shortestMainRestMinutes).toBe(460)
expect(solve(impossible,100).complete).toBe(false)
```

- [ ] **2.** `pnpm exec vitest run packages/planner/src/endurance/solve.test.ts` ausführen. Rot wegen fehlender Funktion oder verletzter Erwartung, nicht wegen der Umgebung.
- [ ] **3.** Test separat mit acht Stunden Lücke minus Vorbereitung. Kurze Fälle vollständig enumerieren und gegen Suche vergleichen. Paare gemeinsam expandieren, nur äquivalente Zustände zusammenlegen. Sortierte größte Ruheblöcke je Fahrer lexikografisch maximieren, danach Fahrzeitstreuung, Spotterzeitstreuung, Blockzahl und Rennleistung. Stabile ID als letzter Gleichstandsentscheid. Suchbudget 2 s als Startwert, abbrechbarer Web Worker, Zeitüberschreitung und unlösbar unterscheiden. Die Vergleichsfixture hat zwei Personen und vier Stints. Alle 16 möglichen Besetzungskombinationen unabhängig durchspielen. Ein 24-h-Fall prüft die Suche unter Zeitbudget.
- [ ] **4.** `pnpm exec vitest run packages/planner/src/endurance/solve.test.ts` erneut ausführen. Alle Fälle grün.
- [ ] **5.** Nur den geprüften Aufgabenumfang lokal committen mit `git commit -m "A32 4.3 – Gemeinsame Fahrer- und Spottersuche"`.

### Aufgabe 4.4 – Bearbeiten, finalisieren und zurückziehen

**Dateien**
- Neu `packages/planner-ui/package.json`, `packages/planner-ui/tsconfig.json`, `packages/planner-ui/src/index.ts`, `packages/planner-ui/src/Timeline.tsx`, `packages/planner-ui/src/plan.css`, `apps/planner-web/src/PlanPage.tsx`, `apps/cloud/src/plan-actions.ts`
- Ändern `apps/cloud/src/commands.ts`, `apps/planner-web/src/main.tsx`, `apps/planner-web/package.json`
- Test `packages/planner-ui/src/timeline.test.ts`

**Schnittstellen**
- Verwendet 3.4 dispatch, 4.1 forecast, 4.2 validate, 4.3 solve
- Liefert `assignRole(plan:Plan,stintId:string,role:"driver"|"spotter",memberId:string):Plan, Timeline(props:TimelineProps):ReactElement`

- [ ] **1.** Test `stableDrag` mit diesen Erwartungen schreiben.

```ts
expect(widthRatio(57,63)).toBeCloseTo(57/63)
expect(afterDrop.stints[1].id).toBe(before.stints[1].id)
expect(afterWithdrawal.canActivate).toBe(false)
```

- [ ] **2.** `pnpm exec vitest run packages/planner-ui/src/timeline.test.ts` ausführen. Rot wegen fehlender Funktion oder verletzter Erwartung, nicht wegen der Umgebung.
- [ ] **3.** Outcast-Stil, Zeitachse mit proportionaler Breite. Drag, Tap und Tastatur teilen dieselbe Aktion. Neuberechnung aller Folgestarts, Konfliktvorschau, Verwerfen, Speichern, versioniertes Undo. Teamobjekt validiert alle Aktionen. Mit finalem Plan Bearbeitung sperren bis explizit geöffnet. Absage jederzeit zulassen, vor Start neu freigeben, live nur betroffene Zukunft öffnen und Benachrichtigungen ersetzen. In PlanPage Pflicht je Fahrer und längste Ruhe anzeigen.
- [ ] **4.** `pnpm exec vitest run packages/planner-ui/src/timeline.test.ts` erneut ausführen. Alle Fälle grün.
- [ ] **5.** Nur den geprüften Aufgabenumfang lokal committen mit `git commit -m "A32 4.4 – Bearbeiten, finalisieren und zurückziehen"`.

## Teilplan 5 – Live-Rennen und Pitwall

**Abnahme.** Spa-Beispiel mit Ansage, Widerruf, echtem Testereignis, Spotterwechsel und später Absage durchspielen. Vorherige Version und tatsächliche Dienste bleiben nachvollziehbar.

### Aufgabe 5.1 – Session koppeln und Stopp erkennen

**Dateien**
- Neu `packages/planner/src/endurance/live.ts`, `apps/cloud/src/live.ts`, `apps/recorder/src/race-events.ts`
- Ändern `apps/recorder/src/recorder.ts`, `apps/cloud/src/commands.ts`, `apps/cloud/src/relay.ts`, `packages/planner/src/index.ts`
- Test `packages/planner/src/endurance/live.test.ts`

**Schnittstellen**
- Verwendet 2.2 Quelle und Epoch, 3.4 dispatch, 4.1 forecast
- Liefert `bind(key:EntryKey,session:SessionRef):Binding, reduceRace(state:RaceState,event:RaceEvent):RaceState`

- [ ] **1.** Test `pitThenActual` mit diesen Erwartungen schreiben.

```ts
expect(next.forecast.starts[3]).toBe(utc("16:35"))
expect(next.plan.stints.map(id)).toEqual(originalIds)
expect(cancelled.forecast.starts[3]).toBe(utc("16:58"))
expect(twice.stops).toHaveLength(1)
expect(later.forecast.starts[3]).toBe(utc("16:37"))
expect(actual.forecast.starts[3]).toBe(utc("16:36"))
```

- [ ] **2.** `pnpm exec vitest run packages/planner/src/endurance/live.test.ts` ausführen. Rot wegen fehlender Funktion oder verletzter Erwartung, nicht wegen der Umgebung.
- [ ] **3.** Nur finalisierte Pläne mit passendem Layout, Auto, Zeit, Typ und bestätigter SessionID/SubSessionID plus Auto binden. Ohne Telemetrie manuelle Ereignisse. Ansage +1/+2 bis erreichbarer Einfahrt anhand Restdistanz, Position und Pace. Demo 16:32, +1 16:35, +2 16:37. Verpasst oder widerrufen neu rechnen. Echte Einfahrt ersetzt Prognose, Ausfahrt aktualisiert Dauer. Durchfahrt, Strafe, Reparatur und widersprüchliche Daten zur Bestätigung. Neue Schlusslücke offen ausweisen.
- [ ] **4.** `pnpm exec vitest run packages/planner/src/endurance/live.test.ts` erneut ausführen. Alle Fälle grün.
- [ ] **5.** Nur den geprüften Aufgabenumfang lokal committen mit `git commit -m "A32 5.1 – Session koppeln und Stopp erkennen"`.

### Aufgabe 5.2 – Dienste und Anwesenheitsprotokoll

**Dateien**
- Neu `packages/planner/src/endurance/history.ts`, `apps/cloud/src/presence.ts`, `packages/planner-ui/src/History.tsx`
- Ändern `apps/cloud/src/team-object.ts`, `apps/cloud/src/privacy.ts`, `packages/planner/src/index.ts`, `packages/planner-ui/src/index.ts`
- Test `packages/planner/src/endurance/history.test.ts`

**Schnittstellen**
- Verwendet 5.1 RaceEvent und tatsächliche Stintgrenzen, 1.4 löschbare Zuordnung
- Liefert `history(events:readonly RaceEvent[],nowMs:number):DutySegment[], checkIn(actor:Actor,key:EntryKey):Promise<void>`

- [ ] **1.** Test `presenceIsNotDuty` mit diesen Erwartungen schreiben.

```ts
expect(confirmedSpotters).toEqual(["mira"])
expect(guestMinutes).toBe(20)
expect(stale.endMs).toBe(lastHeartbeat)
expect(mergedDevices).toHaveLength(1)
```

- [ ] **2.** `pnpm exec vitest run packages/planner/src/endurance/history.test.ts` ausführen. Rot wegen fehlender Funktion oder verletzter Erwartung, nicht wegen der Umgebung.
- [ ] **3.** Expliziter Check-in je Auto, alle 60 s Lebenszeichen, ab 180 s unsicher. Auschecken sofort. Nur bestätigte Übernahme als offizieller Spotter. Fahrer aus bestätigtem Recorder, keine automatische Ablösung bei Trennung. Wechsel innerhalb eines Stints segmentieren. F, S und hell gestricheltes S für Gäste mit Intervallen und Soll/Ist-Dialog, Korrekturen als Nachtrag. Rennabschluss und Export einschließlich gewerteter Runden prüfen.
- [ ] **4.** `pnpm exec vitest run packages/planner/src/endurance/history.test.ts` erneut ausführen. Alle Fälle grün.
- [ ] **5.** Nur den geprüften Aufgabenumfang lokal committen mit `git commit -m "A32 5.2 – Dienste und Anwesenheitsprotokoll"`.

### Aufgabe 5.3 – Live-Plan und gemeinsame Aktionen

**Dateien**
- Neu `packages/planner-ui/src/LivePlan.tsx`, `packages/planner-ui/src/EndurancePanel.tsx`, `apps/planner-web/src/LivePage.tsx`, `apps/overlay/src/endurance/adapter.ts`
- Ändern `apps/cloud/src/commands.ts`, `apps/overlay/electron/preload.cjs`, `apps/overlay/electron/feed.cjs`, `apps/planner-web/src/main.tsx`, `packages/planner-ui/src/index.ts`
- Test `packages/planner-ui/src/live.test.ts`

**Schnittstellen**
- Verwendet 4.4 Timeline, 5.1 reduceRace, 5.2 history, 3.4 dispatch
- Liefert `EndurancePanel(props:LiveProps):ReactElement, LivePlan(props:LiveProps):ReactElement`

- [ ] **1.** Test `lockedPast` mit diesen Erwartungen schreiben.

```ts
expect(editableStints).toEqual([4,5,6])
expect(staleSave.error).toBe("conflict")
expect(newSnapshot.plan.stints[3].driverId).toBe("ben")
```

- [ ] **2.** `pnpm exec vitest run packages/planner-ui/src/live.test.ts` ausführen. Rot wegen fehlender Funktion oder verletzter Erwartung, nicht wegen der Umgebung.
- [ ] **3.** LiveProps mit Snapshot, Actor und send(command):Promise<Reply>. Ist und laufenden Stint auch serverseitig sperren. Zukünftige Rollen und Zeiten als Diff, Undo und explizite Übernahme. Beim Stopp während Bearbeitung erneut vergleichen. Persönliche Ankunft, offene Konflikte, Box und aktueller Fortschritt in beiden Clients.
- [ ] **4.** `pnpm exec vitest run packages/planner-ui/src/live.test.ts` erneut ausführen. Alle Fälle grün.
- [ ] **5.** Nur den geprüften Aufgabenumfang lokal committen mit `git commit -m "A32 5.3 – Live-Plan und gemeinsame Aktionen"`.

### Aufgabe 5.4 – Pitwall, Positionspanel und Kurven

**Dateien**
- Neu `apps/overlay/src/endurance/corners.ts`, `apps/overlay/src/endurance/PitwallColumns.tsx`
- Ändern `apps/overlay/src/PitWall.tsx`, `apps/overlay/src/pitwall.css`, `apps/overlay/src/Circuit.tsx`, `apps/overlay/src/widgets/StandingsWidget.tsx`, `apps/overlay/src/setup/SetupPage.tsx`, `apps/overlay/scripts/demo-pitwall.cjs`, `apps/overlay/package.json`
- Test `apps/overlay/src/endurance/corners.test.ts`

**Schnittstellen**
- Verwendet 5.3 EndurancePanel, A31 Circuit und STANDINGS_COLUMNS
- Liefert `nearbyTurns(trackId:number,pct:number,markers:Turn[]):{last:Turn,next:Turn}|null`

- [ ] **1.** Test `lapWrap` mit diesen Erwartungen schreiben.

```ts
expect(nearbyTurns(spa,.611,turns)?.next.name).toBe("Fagnes")
expect(nearbyTurns(spa,.999,turns)?.next.name).toBe("La Source")
expect(nearbyTurns(other,.611,turns)).toBeNull()
```

- [ ] **2.** `pnpm exec vitest run apps/overlay/src/endurance/corners.test.ts` ausführen. Rot wegen fehlender Funktion oder verletzter Erwartung, nicht wegen der Umgebung.
- [ ] **3.** Nur bestätigte Variante mit kalibriertem Offset, Richtung und Kurvenkomplexen aus freigegebener Quelle. Spa 10–11 Pouhon vor 12–13 Fagnes. Bei fehlender Karte Ring und A31-Rekonstruktion. Outcast-Stil, volle Breite, gemeinsame Positionszellen, eigene Spaltenkonfiguration, 360 echte Samples in 12 s. Demo mit und ohne verknüpftes Rennen, ohne Panel bei Training. Abgleich mit der in SPEC §1a beschriebenen Pitwall. Vor Nutzung fremder Kartendaten Lizenz dokumentieren. Getrenntes Testprofil, keine echten Namen auf Bildern.
- [ ] **4.** `pnpm exec vitest run apps/overlay/src/endurance/corners.test.ts` erneut ausführen. Alle Fälle grün.
- [ ] **5.** Nur den geprüften Aufgabenumfang lokal committen mit `git commit -m "A32 5.4 – Pitwall, Positionspanel und Kurven"`.

## Teilplan 6 – Mobilbetrieb

**Abnahme.** Ohne geöffneten Browser einen Alarm auslösen. Erneutes Öffnen zeigt genau eine Nachricht, verlorene Zustellung bleibt erkennbar.

### Aufgabe 6.1 – Erinnerungen und Alarme

**Dateien**
- Neu `apps/cloud/src/reminders.ts`, `apps/cloud/src/outbox.ts`
- Ändern `apps/cloud/src/team-object.ts`, `apps/cloud/src/commands.ts`
- Test `apps/cloud/src/reminders.test.ts`

**Schnittstellen**
- Verwendet 3.4 Outbox, 5.1 Prognose, 5.2 Check-in
- Liefert `schedule(snapshot:Snapshot,nowMs:number):Reminder[], drain(nowMs:number):Promise<void>`

- [ ] **1.** Test `arrivalBlock` mit diesen Erwartungen schreiben.

```ts
expect(first.remindAt).toBe(start-1800000)
expect(first.dueAt).toBe(start-1200000)
expect(consecutiveRoles).toHaveLength(1)
expect(overdue.remindAt).toBe(nowMs)
```

- [ ] **2.** `pnpm exec vitest run apps/cloud/src/reminders.test.ts` ausführen. Rot wegen fehlender Funktion oder verletzter Erwartung, nicht wegen der Umgebung.
- [ ] **3.** Nächsten Alarm je Team aus allen Aufgaben bestimmen, nach Neustart nachholen. Keine Browserpflicht. Idempotenter Schlüssel aus Mitglied, Block und Anlass, Versionsprüfung vor Versand. Fehlende Anwesenheit ans Team, Verschiebung ab fünf Minuten gegenüber letzter Meldung, alte Aufträge ersetzen.
- [ ] **4.** `pnpm exec vitest run apps/cloud/src/reminders.test.ts` erneut ausführen. Alle Fälle grün.
- [ ] **5.** Nur den geprüften Aufgabenumfang lokal committen mit `git commit -m "A32 6.1 – Erinnerungen und Alarme"`.

### Aufgabe 6.2 – Frühere Übernahme anfragen

**Dateien**
- Neu `apps/cloud/src/requests.ts`, `packages/planner-ui/src/RequestCard.tsx`
- Ändern `apps/cloud/src/commands.ts`, `packages/planner-ui/src/LivePlan.tsx`
- Test `apps/cloud/src/requests.test.ts`

**Schnittstellen**
- Verwendet 6.1 Reminder, 3.4 dispatch
- Liefert `answer(actor:Actor,requestId:string,version:number,accepted:boolean):Promise<Reply>`

- [ ] **1.** Test `staleConsent` mit diesen Erwartungen schreiben.

```ts
expect(late.error).toBe("expired")
expect(current.plan).toEqual(before.plan)
expect(otherMember.status).toBe(403)
```

- [ ] **2.** `pnpm exec vitest run apps/cloud/src/requests.test.ts` ausführen. Rot wegen fehlender Funktion oder verletzter Erwartung, nicht wegen der Umgebung.
- [ ] **3.** Anfrage an betroffene Person mit vorherigem und neuem Beginn, Ankunft, konkretem Einsatz, Revision und Ablauf. Antworten nur für eigene Anfrage im gültigen Zeitfenster. Bei neuer Boxenansage, Ablehnung oder Fristablauf Vorschläge neu berechnen. Zusage gilt nur für die angefragte Ausnahme. Planübernahme separat.
- [ ] **4.** `pnpm exec vitest run apps/cloud/src/requests.test.ts` erneut ausführen. Alle Fälle grün.
- [ ] **5.** Nur den geprüften Aufgabenumfang lokal committen mit `git commit -m "A32 6.2 – Frühere Übernahme anfragen"`.

### Aufgabe 6.3 – Installierbare App und Postfach

**Dateien**
- Neu `apps/planner-web/public/manifest.webmanifest`, `apps/planner-web/public/sw.js`, `apps/planner-web/src/Inbox.tsx`, `apps/cloud/src/push.ts`, `apps/cloud/migrations/0007_push.sql`
- Ändern `apps/planner-web/src/main.tsx`, `apps/planner-web/index.html`, `apps/cloud/src/outbox.ts`, `apps/cloud/src/privacy.ts`, `apps/cloud/src/index.ts`
- Test `apps/cloud/src/push.test.ts`

**Schnittstellen**
- Verwendet 1.4 Löschung, 6.1 drain, 6.2 answer
- Liefert `notify(reminder:Reminder):Promise<"queued"|"sent"|"failed">`

- [ ] **1.** Test `inboxFallback` mit diesen Erwartungen schreiben.

```ts
expect(denied.inbox).toHaveLength(1)
expect(gone.subscription).toBeNull()
expect(offline.canConfirm).toBe(false)
```

- [ ] **2.** `pnpm exec vitest run apps/cloud/src/push.test.ts` ausführen. Rot wegen fehlender Funktion oder verletzter Erwartung, nicht wegen der Umgebung.
- [ ] **3.** Einwilligung, VAPID-Secret serverseitig, dauerhaftes Postfach vor Zustellversuch, 410 entfernt Abo. Push enthält nur Hinweis und internen Verweis. App-Shell und letzter autorisierter Stand pro Benutzer, kein Cache von Anmeldedaten. Bei Abmeldung lokale Daten löschen. 360-px-Ansicht und installierte App mit simuliertem Offlinebetrieb prüfen. Lokale Installationssymbole aus vorhandenen Outcast-Assets in apps/planner-web/public/icons/ erzeugen. Abo-Löschung in 1.4 nachweisen.
- [ ] **4.** `pnpm exec vitest run apps/cloud/src/push.test.ts` erneut ausführen. Alle Fälle grün.
- [ ] **5.** Nur den geprüften Aufgabenumfang lokal committen mit `git commit -m "A32 6.3 – Installierbare App und Postfach"`.

## Teilplan 7 – Strategie

**Abnahme.** Vergleich mit null, einer und drei Lösungen, einmal ohne KI und einmal mit Stub. Manuelles Speichern macht alle bisherigen Vorschläge ungültig.

### Aufgabe 7.1 – Strategie und Fuel Saving

**Dateien**
- Neu `packages/planner/src/endurance/strategy.ts`
- Ändern `packages/planner/src/index.ts`
- Test `packages/planner/src/endurance/strategy.test.ts`

**Schnittstellen**
- Verwendet 4.1 forecast, 4.2 validate, 4.3 solve, 5.1 laufendes Rennen
- Liefert `alternatives(input:RaceInput,version:number):Candidate[], savingThreshold(savedSeconds:number,remainingLaps:number):number|null`

- [ ] **1.** Test `netGain` mit diesen Erwartungen schreiben.

```ts
expect(savingThreshold(70,100)).toBeCloseTo(.70)
expect(savingThreshold(0,100)).toBeNull()
expect(options.length).toBeLessThanOrEqual(3)
expect(noSolution).toEqual([])
expect(options.some(c=>c.netSeconds<0 && c.reason==="fuel")).toBe(false)
```

- [ ] **2.** `pnpm exec vitest run packages/planner/src/endurance/strategy.test.ts` ausführen. Rot wegen fehlender Funktion oder verletzter Erwartung, nicht wegen der Umgebung.
- [ ] **3.** Aus gespeicherter Zukunft und festen Ist-Grenzen Stintlänge, Resttank, Schlussrunde, Reparatur und Fahrerwechsel variieren. Gleiche Alternativen zusammenführen. Kandidaten enthalten Plan, Version, Eingaberevision, erwartete Zeiten, Ruhe, Konflikte, erforderliche Zusagen und Nettoeffekt. 70 s Stopp bei 90 s Pace-Verlust verwerfen. Schaden nur bei gesichertem Wert oder manueller Eingabe.
- [ ] **4.** `pnpm exec vitest run packages/planner/src/endurance/strategy.test.ts` erneut ausführen. Alle Fälle grün.
- [ ] **5.** Nur den geprüften Aufgabenumfang lokal committen mit `git commit -m "A32 7.1 – Strategie und Fuel Saving"`.

### Aufgabe 7.2 – Vergleichen und übernehmen

**Dateien**
- Neu `packages/planner-ui/src/Compare.tsx`, `apps/cloud/src/accept-strategy.ts`
- Ändern `apps/cloud/src/commands.ts`, `packages/planner-ui/src/EndurancePanel.tsx`, `apps/planner-web/src/solver.worker.ts`
- Test `apps/cloud/src/accept-strategy.test.ts`

**Schnittstellen**
- Verwendet 7.1 Candidate, 6.2 answer, 3.4 dispatch
- Liefert `accept(actor:Actor,command:Command,candidate:Candidate):Promise<Reply>`

- [ ] **1.** Test `freshAlternatives` mit diesen Erwartungen schreiben.

```ts
expect(unconfirmed.error).toBe("consent-required")
expect(stale.error).toBe("conflict")
expect(recomputed[0].version).toBe(saved.version)
```

- [ ] **2.** `pnpm exec vitest run apps/cloud/src/accept-strategy.test.ts` ausführen. Rot wegen fehlender Funktion oder verletzter Erwartung, nicht wegen der Umgebung.
- [ ] **3.** Bei Konflikt, Schaden, Stopp, wesentlicher Zeitänderung oder auf Abruf rechnen. Nur verfügbare Anzahl anzeigen. Diff über alle Folgestints. Konditionale Lösungen kennzeichnen. Autorisierte Bestätigung über denselben Versionspfad wie manuelle Änderungen. Server validiert selbst. Bei leerem Vergleich direkte manuelle Umplanung anbieten.
- [ ] **4.** `pnpm exec vitest run apps/cloud/src/accept-strategy.test.ts` erneut ausführen. Alle Fälle grün.
- [ ] **5.** Nur den geprüften Aufgabenumfang lokal committen mit `git commit -m "A32 7.2 – Vergleichen und übernehmen"`.

### Aufgabe 7.3 – Optionale KI-Erklärung

**Dateien**
- Neu `apps/cloud/src/explain.ts`, `packages/planner-ui/src/Explanation.tsx`
- Ändern `apps/cloud/src/index.ts`, `packages/planner-ui/src/Compare.tsx`
- Test `apps/cloud/src/explain.test.ts`

**Schnittstellen**
- Verwendet 7.1 Candidate, 7.2 Vergleich
- Liefert `explain(candidates:readonly Candidate[],locale:"de"|"en"):Promise<Explanation[]>`

- [ ] **1.** Test `aiOptional` mit diesen Erwartungen schreiben.

```ts
expect(await explainWhenQuotaExceeded()).toEqual([])
expect(serializedPrompt).not.toContain("Philipp")
expect(acceptedCandidateIds).not.toContain("invented")
expect(planAfterAi).toEqual(planBeforeAi)
```

- [ ] **2.** `pnpm exec vitest run apps/cloud/src/explain.test.ts` ausführen. Rot wegen fehlender Funktion oder verletzter Erwartung, nicht wegen der Umgebung.
- [ ] **3.** Nur auf Wunsch und pro Kandidatensatz. Allowlist pseudonymisierter Merkmale, keine IDs aus Konten, keine Telemetrierohdaten. Antwort nur mit bekannten Kandidatenreferenzen und Begründungscodes, Zahlen und beschriftete Aktionen aus der lokalen Berechnung. Ungültige Antworten, Timeout und Quotenfehler verwerfen. Ohne KI denselben Vergleich anbieten.
- [ ] **4.** `pnpm exec vitest run apps/cloud/src/explain.test.ts` erneut ausführen. Alle Fälle grün.
- [ ] **5.** Nur den geprüften Aufgabenumfang lokal committen mit `git commit -m "A32 7.3 – Optionale KI-Erklärung"`.

## Abschluss der sieben Teilpläne

- [ ] Abdeckung gegen die sieben Abnahmen des Entwurfs prüfen. Pro Teilplan Testbefehl, Ergebnis und offene Befunde in docs/TESTPLAN.md vermerken. Keine ungeprüfte Live-Abnahme als bestanden markieren.
- [ ] Unter isoliertem Profil den Ausfall der Cloud während eines Fahrerwechsels simulieren. Lokale Anzeigen bleiben funktionsfähig, fremde Daten als veraltet markieren. Nach Wiederverbindung einen Snapshot laden, keinen doppelten Stopp übernehmen.
- [ ] Vor Pilot mit echten Konten gesondert Freigabe für Bereitstellung, Discord-Konfiguration, Datenfristen und Export einholen. Die vorhandenen Kontingente und OAuth-Verfügbarkeit erneut prüfen. Erst nach Freigabe mit einem Fahrzeug über 24 h messen. Berücksichtigen, dass ein Tagesreset während des Rennens einen Engpass verdecken kann. Größtes zusammenhängendes 24-h-Fenster und tatsächliche Abrechnungstage auswerten.
- [ ] Falls Kontingente oder Zuverlässigkeit nicht reichen, lokalen Modus beibehalten, Messwerte und Alternativen vorlegen. Weder automatisch kostenpflichtig hochstufen noch einen weiteren Stream freischalten. Push und Release bleiben separate Entscheidungen.

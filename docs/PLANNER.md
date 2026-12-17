# Endurance Planner für Outcast Endurance

## Teamvorstellung

[Demo direkt im Browser öffnen](https://stintview-planner-test.dancecalendar.workers.dev/) · [Handbuch online lesen](https://stintview-planner-test.dancecalendar.workers.dev/handbuch.pdf)

Der öffentliche Test-Worker liefert ausschließlich die Demo, das Handbuch und einen Gesundheitscheck. Der produktive Login und alle schreibenden Routen sind hier gesperrt. Die Anzeige benötigt weder Discord noch persönliche Daten.

- [Teamhandbuch für Fahrer und Spotter · 18 Seiten](StintView-Teamhandbuch.pdf)
- [Handbuch als durchsuchbarer Markdown-Text](StintView-Teamhandbuch.md)
- [Interaktive Offline-Demo als HTML-Datei](StintView-Planner-Demo.html)

Die HTML-Datei lokal speichern und im Browser öffnen. Die Bilder sind eingebettet. Alle Namen, Runden und Termine sind Beispiele. Die Demo sendet keine Nachrichten und benötigt kein Konto. Ein Neuladen setzt sie zurück. Sie zeigt den geplanten Ablauf unabhängig vom Entwicklungsstand der App.

### Ein Rundgang in drei Minuten

1. In der Pitwall fährt die #17 in Spa. Unter der Karte stehen die letzte und die nächste benannte Kurve. Über „Spalten wählen“ lässt sich das Klassement anpassen.
2. „Live-Plan & Umplanung“ öffnen. In Stint 2 war Anna eingeplant, tatsächlich hat Mira gespottet. Im Protokoll stehen auch die übrigen Anwesenden.
3. „Box nächste Runde“ wählen. Der nächste Stint beginnt in der Prognose um 16:35 statt 16:58 Uhr. Der folgende Einsatz rückt ebenfalls 23 Minuten vor. Die Ansage lässt sich widerrufen.
4. Über „Ab 16:35 umplanen“ einen künftigen Einsatz in derselben Spalte verschieben. Am Handy das Zielfeld antippen. Änderungen prüfen und übernehmen. Der Strategievergleich greift auf die neue Version zu.
5. Für die Vorbereitung neu laden und „Stintplan“ öffnen. Die rote Markierung steht für das Fahren, die blaue für den Spotter. Die hell gestrichelten Felder der Historie dokumentieren zusätzliche Anwesenheit.

## Entwicklung

Das [Konzept](superpowers/specs/2026-12-17-endurance-planner-design.md) beschreibt den Zielzustand. Die [Aufgaben und Abnahmekriterien](superpowers/plans/2026-12-17-endurance-planner.md) trennen lokale Tests, Simulation und späteren Pilotbetrieb.

### Lokaler Test des Workers

Nach Installation der Workspace-Abhängigkeiten im Ordner `apps/cloud` ausführen. Die lokale Testdatenbank liegt getrennt von StintView unter `.wrangler`. Der Desktop-Teamserver verwendet weiterhin seinen bisherigen Port.

```powershell
$env:WRANGLER_SEND_METRICS = 'false'
pnpm exec wrangler d1 migrations apply stintview-local --local
pnpm dev
```

Unter `http://localhost:8797/api/v1/health` muss der Dienst mit HTTP 200 antworten. Ohne Anmeldung liefert `/api/v1/session` HTTP 401. Für die automatisierten Tests genügen simulierte Discord-Antworten. Die OAuth-Anmeldung benötigt eine gesondert eingerichtete Discord-Anwendung mit der Rücksprungadresse `http://localhost:8797/api/v1/auth/discord/callback`. Nur im lokalen Worker in der ignorierten Datei `.dev.vars` die Werte `DISCORD_CLIENT_ID`, `DISCORD_CLIENT_SECRET` und `ADMIN_DISCORD_ID` setzen. Keine Secrets in die Desktop-App, Demo oder Versionsverwaltung übernehmen.

### Anmeldung und Zugriff

Für den Pilot ist nur eine geschlossene Gruppe vorgesehen. Ein Beitritt erfordert eine aktive Einladung und eine explizite Bestätigung nach der Discord-Anmeldung. Der Administrator kann den Link rotieren und ein Mitglied entfernen. Beim freiwilligen Austritt verliert ein Mitglied seinen Zugriff. Bei einer Sperre funktioniert der alte Link auch nach einer erneuten Anmeldung nicht.

Die Desktop-Kopplung verwendet zwei getrennte Werte. Nur der Bestätigungscode gelangt in das Browserfragment. Nach spätestens zwei Minuten muss eine neue Kopplung begonnen werden. Das dauerhafte Gerätesecret verlässt den Electron-Hauptprozess nur zur Anmeldung beim Dienst. Der lokale Test prüft die Verschlüsselung mit einem Ersatz für den Betriebssystemspeicher.

Vor einem echten Pilot müssen Datenfristen und organisatorischer Zugriff geklärt sein. Ein persönlicher Export und ein Team-Export haben unterschiedliche Inhalte. Eine Kontolöschung darf nicht mit dem Entkoppeln eines Geräts verwechselt werden. Für die Tests ausschließlich künstliche Konten verwenden.

### Getrennte Testumgebung

Im lokalen Testprofil darf `STINTVIEW_CLOUD_ORIGIN` bei gesetztem `STINTVIEW_HOME` auf eine eigene HTTPS-Testumgebung zeigen. Jede Adresse verwendet einen eigenen Geräteschlüssel. Standard ist `http://localhost:8797`. Für die schreibgeschützte Vorschau die Adresse nicht umstellen. Ohne aktiviertes Cloud-Team verwendet der Desktop weiterhin die lokalen Einstellungen.

Für den schreibgeschützten Worker `stintview-planner-test` erzeugt `node preview/prepare.mjs` im Ordner `apps/cloud` eine lokale Vorschau unter `.wrangler/preview`. Die Konfiguration verweist ohne Argument auf eine Platzhalter-ID. Nur die beiden explizit kopierten Dateien sind als Assets vorgesehen. Die Freigabe der Demo umfasst weder ein Update des Haupt-Workers noch echte Konten. Ein Deployment des normalen `wrangler.jsonc` wäre eine andere Umgebung.

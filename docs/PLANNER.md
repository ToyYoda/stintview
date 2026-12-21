# Endurance Planner für Outcast Endurance

Eigener Server statt Cloudflare: [HEIMSERVER.md](HEIMSERVER.md).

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

### Postfach und optionale Push-Hinweise

Für den geschlossenen Test die D1-Migration für Push-Abonnements auf der separaten Testdatenbank anwenden. Ohne Schlüssel bleibt das Postfach nutzbar. Für Web Push benötigt der Worker ein zusammengehöriges P-256-Schlüsselpaar. `VAPID_PRIVATE` ausschließlich als serverseitiges Secret im JWK-JSON-Format hinterlegen. `VAPID_PUBLIC` enthält den unkomprimierten öffentlichen Schlüssel als Base64url. `ORIGIN` muss zur Umgebung passen. Keine privaten Schlüssel in den Browser-Build oder ins Repository übernehmen.

Eine Nachricht wird zuerst gespeichert. Bei erteilter Einwilligung geht anschließend ein leerer Push an den unterstützten Browserdienst. Der Service Worker zeigt einen neutralen Hinweis an und öffnet das Postfach. Bei einer abgelaufenen Subscription mit HTTP 404 oder 410 wird das Abonnement entfernt. Im Browser werden die statische App und eine reduzierte Planansicht für das zuletzt angemeldete Konto getrennt gespeichert. Die öffentliche Vorschau hat weiterhin keinen Kontozugang.

### Pitwall im Rennen

Bei gekoppelten Rennen öffnet ein Klick auf die Live-Zeile den Stintplan. Vergleiche die aktuellen und geplanten Dienste, bevor du Änderungen übernimmst. Wenn zwischenzeitlich ein Stopp erfasst wurde, prüfe die neu berechneten Zeiten noch einmal. Im lokalen Demo-Modus zeigen `--linked` und `--practice` den Unterschied zwischen einem verknüpften Rennen und einer Trainingssitzung. Der isolierte Test mit Spa verwendet eine vereinfachte [Kursgeometrie von Tomislav Bacinger](https://github.com/bacinger/f1-circuits) unter MIT-Lizenz. Kurvenangaben in der Demo sind Näherungen. Für echte iRacing-Layouts fehlt die bestätigte Kalibrierung.

### Rennübersicht

Alle Teams wählen aus derselben Rennliste: [apps/cloud/catalog/iracing.json](../apps/cloud/catalog/iracing.json). Sie wird je Saison aus dem offiziellen iRacing-Saisonplan gepflegt und enthält nur Rennen, die die Auswahlregel erfüllen (ab sechs Stunden, NEC, GT Endurance Series am Samstag). Der Server holt sie beim Start und täglich, niemand muss sie einspielen. Für Änderungen dieselben Werte für `source`, `id` und `slot` verwenden, sonst entsteht ein neuer Start.

### Kalender ausprobieren

[Beispiel für einen Kalenderimport](fixtures/planner-demo.json) mit vier frei erfundenen Testslots. Die Datei enthält ein 24-Stunden-Rennen, einen kurzen NEC-Lauf und zwei GT3-Samstagsstarts. Keine offizielle Terminquelle. Für Änderungen dieselben Werte für `source`, `id` und `slot` verwenden. Die Startzeit `startMs` ist UTC in Millisekunden. `officialDay` bezieht sich auf den offiziellen Zeitplan (0 Sonntag, 6 Samstag), `durationSec` auf die Dauer in Sekunden. Das Team behält bei einem geänderten Katalogtermin zuerst seine bestehende Rennkopie.

Das [Konzept](superpowers/specs/2026-12-17-endurance-planner-design.md) beschreibt den Zielzustand. Die [Aufgaben und Abnahmekriterien](superpowers/plans/2026-12-17-endurance-planner.md) trennen lokale Tests, Simulation und späteren Pilotbetrieb.

### Verfügbarkeit für einen Renntermin

Trage für jeden Starttermin getrennt ein, wann du Zeit hast. Für Samstag 18 bis 23 Uhr und Sonntag 7 bis 13 Uhr legst du zwei Zeitfenster an. Wenn du über Mitternacht verfügbar bist, wählst du als Ende das Datum des Folgetags. Beim Wechsel zur Winterzeit gibt es manche Uhrzeiten zweimal. Wähle dann den passenden UTC-Versatz. In Berlin ist 02:30 Uhr mit +02:00 das erste Mal und mit +01:00 das zweite Mal.

Im Profil stehen anfangs zwei Fahrstints und drei aktive Stints am Stück. Du kannst beide Grenzen für den Termin anpassen. Zwei Fahrstints mit einem anschließenden Spottereinsatz zählen als drei aktive Stints. Wenn du nur spotten möchtest, markiere das bei der Anmeldung. Die Fahrzeugzuordnung übernimmt die Teamleitung. Freie Zeit allein ist noch kein zugeteilter Dienst.

### Lokaler Test des Workers

Zuerst im Repository mit `pnpm --filter @stintview/planner-web build` die Weboberfläche bauen. Der Worker verwendet das Ergebnis aus `apps/planner-web/dist`. Nach Änderungen an der Oberfläche erneut bauen.

Nach Installation der Workspace-Abhängigkeiten im Ordner `apps/cloud` ausführen. Die lokale Testdatenbank liegt getrennt von StintView unter `.wrangler`. Der Desktop-Teamserver verwendet weiterhin seinen bisherigen Port.

```powershell
$env:WRANGLER_SEND_METRICS = 'false'
pnpm exec wrangler d1 migrations apply stintview-local --local
pnpm dev
```

Unter `http://localhost:8797/api/v1/health` muss der Dienst mit HTTP 200 antworten. Ohne Anmeldung liefert `/api/v1/session` HTTP 401. Für die automatisierten Tests genügen simulierte Discord-Antworten. Die OAuth-Anmeldung benötigt eine gesondert eingerichtete Discord-Anwendung mit der Rücksprungadresse `http://localhost:8797/api/v1/auth/discord/callback`. Nur im lokalen Worker in der ignorierten Datei `.dev.vars` die Werte `DISCORD_CLIENT_ID`, `DISCORD_CLIENT_SECRET` und `ADMIN_DISCORD_ID` setzen. Keine Secrets in die Desktop-App, Demo oder Versionsverwaltung übernehmen.

### Anmeldung und Zugriff

Für den Pilot ist nur eine geschlossene Gruppe vorgesehen. Ein Beitritt erfordert eine aktive Einladung und eine explizite Bestätigung nach der Discord-Anmeldung. Der Administrator kann den Link rotieren und ein Mitglied entfernen. Beim freiwilligen Austritt verliert ein Mitglied seinen Zugriff. Eine Sperre macht den bisherigen Einladungslink für alle ungültig, danach bei Bedarf einen neuen erzeugen. Unter „Team“ lässt sich die Teamleitung übergeben. Das ist nötig, bevor die Teamleitung ihr Konto löscht.

Die Desktop-Kopplung verwendet zwei getrennte Werte. Nur der Bestätigungscode gelangt in das Browserfragment. Nach spätestens zwei Minuten muss eine neue Kopplung begonnen werden. Das dauerhafte Gerätesecret verlässt den Electron-Hauptprozess nur zur Anmeldung beim Dienst. Der lokale Test prüft die Verschlüsselung mit einem Ersatz für den Betriebssystemspeicher.

Vor einem echten Pilot müssen Datenfristen und organisatorischer Zugriff geklärt sein. Ein persönlicher Export und ein Team-Export haben unterschiedliche Inhalte. Eine Kontolöschung darf nicht mit dem Entkoppeln eines Geräts verwechselt werden. Für die Tests ausschließlich künstliche Konten verwenden.

### Stintlänge und Mindestrunden prüfen

Bei 100 Litern nutzbarem Tankinhalt, einem Liter Reserve und 3,4 Litern je Runde reichen 99 Liter für 29 volle Runden. Mit einer Rundenzeit von 2:21,350 ergibt das **1:08:19,150** reine Fahrzeit. Die Prognose berücksichtigt zusätzlich die eingestellten Verluste für Boxengasse, Service sowie Ein- und Ausfahrt. Nach dem Zieleinlauf fällt kein weiterer Stopp an. Ohne Tankrate und Reifenzeit gilt der Boxenverlust für den ganzen Stopp. Sobald einer der beiden Werte gesetzt ist, steht er nur noch für die Durchfahrt, die Standzeit rechnet der Planner dazu.

Für Rennen mit der vereinbarten Fair-Share-Regel teilst du die geschätzten Teamrunden durch die Zahl der bei iRacing gemeldeten Fahrer und anschließend durch vier. Runde erst das Ergebnis auf. Bei zwei Fahrern sind für 100 und 104 Teamrunden jeweils 13 Runden pro Fahrer nötig. Steigt die Prognose auf 105 Runden, werden es 14. Eine gemeldete Reserve zählt mit, reine Spotter ohne Fahrermeldung zählen nicht mit.

### Trainingsdaten im geschlossenen Test

Standardmäßig bleiben Trainingswerte lokal. Für den technischen Test kann der Gerätebetreiber im isolierten Testprofil zwei Umgebungsvariablen setzen. `STINTVIEW_TRAINING_TEAM` muss der ID des ausgewählten Cloud-Teams entsprechen. `STINTVIEW_TRAINING_SINCE` gibt den Freigabezeitpunkt als Millisekunden seit dem 1. Januar 1970 UTC an. Nur neuere geeignete Trainingsrunden dürfen in die Zusammenfassung eingehen. Das schließt lokal importierte Runden ein. Verwende dafür ausschließlich synthetische Testdaten. Zum Beenden der Freigabe entferne die Variablen vor dem nächsten Start. Bereits übertragene Daten werden dadurch nicht gelöscht.

### Getrennte Testumgebung

Im lokalen Testprofil darf `STINTVIEW_CLOUD_ORIGIN` bei gesetztem `STINTVIEW_HOME` auf eine eigene HTTPS-Testumgebung zeigen. Jede Adresse verwendet einen eigenen Geräteschlüssel. Standard ist `http://localhost:8797`. Für die schreibgeschützte Vorschau die Adresse nicht umstellen. Ohne aktiviertes Cloud-Team verwendet der Desktop weiterhin die lokalen Einstellungen.

Für den schreibgeschützten Worker `stintview-planner-test` erzeugt `node preview/prepare.mjs` im Ordner `apps/cloud` eine lokale Vorschau unter `.wrangler/preview`. Die Konfiguration verweist ohne Argument auf eine Platzhalter-ID. Nur die beiden explizit kopierten Dateien sind als Assets vorgesehen. Die Freigabe der Demo umfasst weder ein Update des Haupt-Workers noch echte Konten. Ein Deployment des normalen `wrangler.jsonc` wäre eine andere Umgebung.

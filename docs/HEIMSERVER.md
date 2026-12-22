# Endurance Planner auf dem eigenen Server

Der Planner läuft ohne Cloudflare-Konto in einem Docker-Container. Es ist derselbe Dienst wie für Cloudflare, ausgeführt mit Miniflare und workerd. Tageskontingente und die automatische Drosselung der Telemetrie entfallen.

**Grenzen.** Alle Daten liegen auf einem Rechner. Fällt dort Strom oder Internet aus, fehlen Live-Plan und Erinnerungen bis zur Rückkehr, danach laufen fällige Erinnerungen nach. Miniflare ist eigentlich ein Entwicklungswerkzeug. Vor dem ersten echten Rennen deshalb einen mehrtägigen Probelauf machen. Der Zusatz „KI-Erklärung“ steht ohne Workers AI nicht zur Verfügung.

## Voraussetzungen

- Linux auf x86-64 oder ARM64 mit Docker und Compose. Für den Container genügen 2 Kerne, 2 GB RAM und 16 GB Platz.
- Eine feste HTTPS-Adresse über einen Reverse Proxy, zum Beispiel Caddy. Ohne HTTPS funktionieren Anmeldung, Push und Handy-App nicht.
- Eine Discord-Anwendung (Discord Developer Portal, OAuth2) mit der Weiterleitung `https://<adresse>/api/v1/auth/discord/callback`.

## Einrichten

1. Repository auf den Server holen und in `apps/cloud/selfhost` die Datei `.env.example` nach `.env` kopieren. `chmod 600 .env` setzen und Adresse, eigene Discord-ID, Client-ID und Client-Secret eintragen.
2. Datenordner anlegen. Der Dienst läuft als Benutzer 1000:

   ```bash
   mkdir -p /srv/stintview/data /srv/stintview-backup
   chown -R 1000:1000 /srv/stintview/data /srv/stintview-backup
   ```

   `/srv/stintview-backup` am besten auf einer anderen Platte einhängen. In einem unprivilegierten Proxmox-Container gehört der Ordner auf dem Host dann dem Benutzer 101000.
3. Bauen, Push-Schlüssel erzeugen und starten:

   ```bash
   docker compose build
   docker compose run --rm --no-deps -T stintview node vapid.mjs >> .env
   docker compose up -d
   docker compose logs -f
   ```

   Die Push-Schlüssel nur einmal erzeugen. Neue Schlüssel machen alle bestehenden Push-Anmeldungen ungültig.
4. Im Reverse Proxy die Adresse weiterleiten. Für Caddy:

   ```
   stintview.example.org {
       reverse_proxy <ip-des-containers>:8797
   }
   ```

   Port 8797 selbst nicht am Router freigeben.
5. Die Adresse öffnen, mit Discord anmelden, unter **Mein Profil** den Namen eintragen und unter **Meine Teams** das Team anlegen. Jede angemeldete Person kann bis zu zehn Teams gründen und ist dort Teamchef; `ADMIN_DISCORD_ID` pflegt nur die Rennliste. Live-Daten bekommt jedes Team, ein Neustart ist dafür nicht nötig. Der PC eines Fahrers sendet an das Team, für das er beim laufenden Start gemeldet ist.
6. Auf jedem Rennrechner StintView öffnen, im Reiter **Team** die Adresse `https://<adresse>` eintragen, **Mit dem Planner verbinden** wählen und den PC im Browser bestätigen. Die Person muss dafür schon Mitglied eines Teams sein.

## Sicherung und Rückspielen

Einmal täglich kopiert der Dienst alle Datenbanken im laufenden Betrieb nach `/srv/stintview-backup/<Datum>`, prüft die Kopien und behält 14 Stände. Fehler stehen im Protokoll als `Backup failed`.

Zum Rückspielen `docker compose down`, den Inhalt von `/srv/stintview/data` beiseitelegen, einen Sicherungsordner dorthin kopieren, Besitzer 1000 setzen und wieder starten. Die `.env` ist nicht Teil der Sicherung und muss getrennt aufbewahrt werden.

## Aktualisieren und prüfen

```bash
git pull && docker compose up -d --build
```

Nicht während eines Rennens aktualisieren, der Dienst ist dabei kurz weg. Datenbankänderungen spielt er beim Start selbst ein. `https://<adresse>/api/v1/health` antwortet mit `{"ok":true}`. Endet die Discord-Anmeldung mit 401, zeigt `docker compose logs` den Grund. „certificate is not trusted“ bedeutet fehlende Stammzertifikate im Image.

Die Rennliste holt der Server beim Start und danach täglich von GitHub. Eine andere Quelle lässt sich mit `CATALOG_URL` in `.env` setzen. Klappt der Abruf nicht, steht „Race list update failed“ im Protokoll, die bisherigen Rennen bleiben.

Vor Änderungen am Paket: `pnpm --filter @stintview/planner-web build`, dann `pnpm --filter @stintview/cloud selfhost:smoke`. Der Test startet den Dienst mit künstlichen Konten, beendet ihn hart und prüft Neustart, WebSocket, gesperrte interne Pfade, Sicherung und Rückspielen.

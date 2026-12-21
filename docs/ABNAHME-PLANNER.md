# Lokale Abnahme des Endurance Planners

[Planner öffnen](http://127.0.0.1:19850/). Der Test läuft auf diesem PC mit sechs fiktiven Teammitgliedern. Die Termine und alle Datenbankänderungen liegen nur im Speicher des lokalen Testservers. Die eigentliche StintView-Installation bleibt unberührt.

## Ein Durchlauf in Spa

1. **Startstand prüfen.** Du bist Alex, Teamchef im Team Outcast Test. Das 24-Stunden-Rennen enthält 21 Stints mit jeweils einem Fahrer und einem Spotter. Die Startzeit liegt 15 Minuten nach dem Start des Testservers. Für den folgenden Vergleich kannst du sofort beginnen.
2. **Plan ändern.** Ziehe einen Fahrer auf eine andere Person in derselben Spalte oder tippe eine Zelle an. Prüfe die Warnung, wenn beide Rollen auf dieselbe Person fallen. Wähle für den Referenzlauf **Verwerfen**. Die automatische Suche kannst du mit **Neu generieren** separat testen.
   Kürze außerdem unter **Meine Verfügbarkeit** dein Zeitfenster und speichere. Der Plan markiert deine Stints außerhalb davon gelb. **Neu generieren** besetzt sie um.
3. **Rennen starten.** Wähle **Plan finalisieren**, dann **Manuell starten** und **Einchecken**. Die Anmeldung allein bedeutet keinen offiziellen Spotterdienst.
4. **Strategie vergleichen.** Gib unter Fuel Saving den Zielverbrauch 3,1 l/Runde und als Pace-Verlust 0,05 s/Runde ein. Wähle **Alternativen berechnen**. Im unveränderten Testplan ergab das kurz nach dem Serverstart einen Stopp weniger. Prüfe die geänderten Dienste vor **Übernehmen**. Der Plan erhält eine neue Versionsnummer. Das Ergebnis hängt vom Zeitpunkt und von der aktuellen Planung ab.
5. **Boxenansage prüfen.** Verwende als Position 0,6, als Einfahrt 0,91 und als Rundenzeit 141,35 Sekunden. Vergleiche nächste und übernächste Runde, widerrufe die Ansage und erfasse anschließend eine tatsächliche Ein- und Ausfahrt. Die Zukunft muss sich an den neuen Zeiten ausrichten.
6. **Zweite Person testen.** Öffne [Blair](http://127.0.0.1:19850/test?user=1) in einem privaten Browserfenster. Im normalen Fenster bleibt [Alex](http://127.0.0.1:19850/test?user=0) angemeldet. Prüfe die Rollen, Anwesenheit und Postfachmeldungen. Die Kontowahl gilt jeweils für das gesamte Browserprofil.

## Grenzen und Neustart

Hier laufen der gebaute Web-Client, Worker, D1 und Teamobjekt lokal. Die Anmeldung wird nur im Testskript simuliert. Externe Discord-Anmeldung, echte Push-Zustellung, Workers AI, ein echter Simulator und eine gekoppelte Desktop-Pitwall sind nicht Teil dieses Durchlaufs. Keine privaten Daten eingeben. Nach Abmeldung bleibt das jeweilige Testkonto bis zum Neustart abgemeldet.

Für einen neuen Durchlauf im Projektordner zunächst den bisherigen Testserver beenden oder einen freien anderen Port wählen. Bei einem geänderten Web-Client zuerst neu bauen.

```powershell
pnpm --filter @stintview/planner-web build
node scripts/acceptance.cjs 19852
```

Danach [neuen Durchlauf öffnen](http://127.0.0.1:19852/). Zum Beenden im zugehörigen Terminal Strg+C drücken. Die lokale Offlineansicht kann im Browser verbleiben. Vor Beenden abmelden, um sie zu entfernen.

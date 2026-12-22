# StintView – Release Notes

Alle veröffentlichten Versionen, neueste zuerst. Installer und Updates: [GitHub Releases](https://github.com/ToyYoda/stintview/releases) – die App aktualisiert sich selbst.

## 0.28.0 – noch nicht veröffentlicht

- **Teams aus dem Planner:** StintView übernimmt deine Teams jetzt aus dem Planner. Im Reiter **Team** die Adresse des Planners eintragen, einmal im Browser bestätigen, fertig. Bist du in mehreren Teams, wählst du dort, für welches StintView gerade läuft. Für einen Start, für den du eingetragen bist, wechselt StintView eine Stunde vorher selbst zum richtigen Team.
- **Kein Team-Server mehr in StintView:** Der PC des Teamchefs muss nicht mehr durchlaufen, Portfreigabe und Einladungscodes entfallen. **Alle müssen sich einmal neu verbinden**, alte Teams werden nicht übernommen. Dafür brauchst du ein Konto im Planner (Anmeldung mit Discord) und die Mitgliedschaft in einem Team dort.
- **Rundenzeiten:** Deine Durchschnittswerte gehen nur noch ans Team, wenn du es im Reiter **Team** einschaltest. Einzelne Runden bleiben auf deinem PC.
- **Pitwall:** Neues Fenster für den zweiten Monitor mit Klassement, Streckenkarte, Zeiten, Sprit, Wetter und Telemetrie auf einen Blick.

## 0.27.8 – 12.12.2026

- **Namen mit Umlauten und Akzenten, zweiter Teil:** Fuhr jemand mit einem chinesischen Namen mit, konnten in 0.27.7 wieder alle Namen mit Zeichen wie ä, ö, ü oder é falsch angezeigt werden. Das ist behoben.

## 0.27.7 – 11.12.2026

- **Namen mit Umlauten und Akzenten:** Seit dem letzten iRacing-Update wurden Namen mit Zeichen wie ä, ö, ü, ß oder é in den Panels falsch angezeigt (z. B. „GaiÃer“ statt „Gaißer“). Jetzt stimmen sie wieder, auch bei älteren Aufzeichnungen. Außerdem fehlen Buchstaben wie š, ž oder Œ nicht mehr.

## 0.27.6 – 07.12.2026

- **Startaufstellung vor dem Start:** In der Startaufstellung und in der Einführungsrunde zeigen Position, Duell, Relative und Wertung jetzt die Startaufstellung aus dem Qualifying. So weiß jeder, wo er beim Start hingehört. Ab Grün gilt wie bisher die Reihenfolge auf der Strecke.

## 0.27.5 – 07.12.2026

- **Bremsdruck in Schikanen:** Eine Schikane zählt jetzt als eine Kurve. Vorher zeigte das Eingaben-Panel nach einer Schikane nur den schwächeren zweiten Bremspunkt an, jetzt bleibt der höchste Wert stehen. Eine neue Kurve beginnt erst, wenn die Bremse mindestens 1,5 Sekunden gelöst war.

## 0.27.4 – 07.12.2026

- **Maximaler Bremsdruck der letzten Kurve:** Das Eingaben-Panel zeigt jetzt, wie stark in der letzten Kurve höchstens gebremst wurde („max 87 %“). Eine rot gestrichelte Linie im Verlauf und ein weißer Strich am Bremsbalken markieren den Wert. Er bleibt auch über lange Geraden stehen und wird erst beim nächsten Anbremsen durch den neuen ersetzt. Leichtes Antippen der Bremse unter 10 % zählt nicht.

## 0.27.3 – 01.12.2026

- **Recenter-Knopf trotz HidHide festlegen:** Wer sein Lenkrad mit HidHide vor anderen Programmen versteckt, konnte den Lenkradknopf bei „Recenter mit iRacing koppeln“ nicht festlegen, auch wenn StintView in HidHide freigegeben war. Jetzt erkennt StintView den Knopf auch auf einem zweiten Weg, bei dem die Freigabe greift. Danach StintView einmal ganz beenden (Tray-Symbol → Beenden) und neu starten.

## 0.27.2 – 23.11.2026

- **Anzeigen kurz leer, Sprit-Panel oft ohne Daten:** iRacing liefert etwa einmal pro Minute einen leeren Datensatz. StintView hielt ihn für eine neue Session: Die Anzeigen waren dann kurz leer („Noch keine Daten“), und das Sprit-Panel verlor seine gemessenen Runden. Solche Datensätze werden jetzt übergangen.
- **Spalte „Stint“ bei den anderen Autos:** Boxenstopps wurden zwar erkannt, gingen aber durch fehlerhafte Datensätze wieder verloren. Am Ende standen fast alle Autos so da, als wären sie seit dem Start ohne Stopp gefahren. Jetzt bleibt jeder Stopp erhalten.
- **Spalte „Stint“ beim eigenen Auto:** Die Zahl war immer eine Runde höher als bei den anderen, weil die Einführungsrunde mitzählte. Jetzt wird das eigene Auto genauso gezählt wie die anderen. Nur ein Stopp mit neuen Reifen startet die Zählung neu, nach reinem Tanken zählt sie weiter.

## 0.27.1 – 23.11.2026

- **Spalte „Stint“ im Rennen:** zeigte meist nur „–“. StintView hat seine Zählung der Boxenstopps mitten im Rennen immer wieder verloren. Jetzt bleibt sie über das ganze Rennen erhalten – bei allen Autos, die seit dem Rennbeginn gesehen wurden. Wer StintView erst mitten im Rennen startet, sieht bei einem Auto weiter „–“, bis es an die Box fährt.
- **Positionen im Training und Qualifying:** Position, Relative und Wertung zeigen jetzt immer die offizielle Platzierung von iRacing. Das Relative zeigte dort vorher die Reihenfolge auf der Strecke.

## 0.27.0 – 14.11.2026

- **Neues Panel „Discord-Video“:** zeigt das Bild eines anderen Fensters im Overlay oder in VR – gedacht für eine Kamera oder Bildschirmübertragung aus Discord. Hol das Video in Discord per Pop-out in ein eigenes Fenster und wähle es im StintView-Fenster unter **Anzeigen → Discord-Video → Fenster wählen …** (mit Vorschaubildern). Discords Rand lässt sich oben/unten/links/rechts abschneiden. Das Fenster darf nicht minimiert sein. Bis zu 15 Bilder pro Sekunde, ohne Ton.
- **VR: Position, Relative und Duell fehlten manchmal:** Wer kurz nach dem Start von iRacing ins Auto stieg, während die VR-Panels noch aufgebaut wurden, sah einige Panels gar nicht in der Brille. Jetzt erscheinen alle.
- **Sessions mit ungewöhnlichen Namen:** Ein Team- oder Fahrername wie „- TEAM -“ machte iRacings Session-Daten für StintView unlesbar – dann fehlten Namen, Session-Art und mehr. Solche Namen werden jetzt richtig gelesen.

## 0.26.0 – 14.10.2026

- **Verschlüsselte Verbindung zum Team-Server:** Alles, was zwischen euren PCs und dem Team-Server läuft – Telemetrie, Zugangsdaten, Funk, Rundenzeiten –, ist jetzt verschlüsselt. Mitlesen, z. B. im selben WLAN, ist nicht mehr möglich.
  - Ihr müsst nichts tun: Die Einladung bleibt Adresse + Code, bestehende Teams wechseln nach dem Update von selbst, niemand muss neu beitreten.
  - StintView merkt sich beim ersten Kontakt das Zertifikat eures Team-Servers und spricht danach nur noch mit genau diesem Server.
  - Aktualisiert ein Teammitglied vor dem Teamchef, läuft die Verbindung so lange wie bisher weiter, bis auch der Team-Server aktualisiert ist.
  - Im Reiter **Team** steht jetzt, ob die Verbindung verschlüsselt ist, dazu der Anfang des Zertifikat-Fingerabdrucks. Beim Teamchef steht zusätzlich das Zertifikat seines Servers zum Vergleichen.
- **Für den Teamchef:** Neben `teams.json` liegen jetzt die Zertifikatsdateien `tls-key.pem` und `tls-cert.pem`. Den ganzen Ordner `%APPDATA%\StintView\server` sichern und beim PC-Wechsel mitnehmen – sonst meldet StintView bei allen „anderes Zertifikat“, und alle müssen neu beitreten.
- Ältere StintView-Versionen erreichen einen aktualisierten Team-Server nicht mehr und melden „encrypted connection required – update StintView“. Ein Neustart der App holt das Update.
- StintView steht jetzt unter der **MIT-Lizenz**.

## 0.25.1 – 12.10.2026

- **Position und Wertung am Rennende:** Fahrer, die vor dir ins Ziel kommen und aussteigen, bleiben in der Liste – du rückst dadurch nicht mehr auf. Wer im Ziel ist, bleibt in der Reihenfolge der Zieldurchfahrt, auch wenn ein Späterer auf der Auslaufrunde schneller fährt. Auch Autos, die während des Rennens die Verbindung verlieren, bleiben an ihrem Platz.
- **Panels flackern nicht mehr:** Die Panels blitzten ab und an kurz auf und änderten dabei minimal ihre Größe – bei jedem längeren Namen oder jeder breiteren Zahl. Jetzt wachsen sie sofort, werden aber erst wieder kleiner, wenn der Inhalt einige Sekunden lang kleiner geblieben ist. Gilt am Monitor und in VR.
- **Sprit-Panel zählt alle Runden:** Runde 1 fehlte, und nach dem Aus- und Wiedereinsteigen in der Box wurde im ganzen Stint keine Runde mehr gezählt. StintView erkennt die Runden jetzt am Überfahren der Ziellinie statt an iRacings Rundenzähler, der an diesen Stellen springt. Startplatz bis Linie, Einführungs- und Auslaufrunde zählen weiterhin nicht, Boxenrunden bleiben grau. Davon profitieren auch die Rundenzeiten für den Stintplaner.
- **Stint-Spalte:** Bei manchen Autos stand bis zu ihrem ersten Boxenstopp nur „–“. Außerdem merkt sich StintView die Stopps jetzt auch über einen Neustart der App in derselben Session.

## 0.25.0 – 12.10.2026

- **Weniger Last für iRacing:** StintView braucht deutlich weniger Rechenleistung – im Test etwa ein Viertel von vorher. Das soll iRacing wieder mehr fps lassen, vor allem am Monitor.
  - Das Eingaben-Panel zeichnet höchstens 30-mal pro Sekunde, statt mit jedem Bild des Monitors (bei 240 Hz waren das 240-mal).
  - Keine Animationen mehr in den Panels: Der Nähe-Balken im Duell springt jetzt, statt zu gleiten. „Gelb voraus“ blinkt weiter.
  - Alle Panels nutzen gemeinsam eine Verbindung zum Team-Server, und jedes bekommt nur die Daten, die es anzeigt.
  - Die Session-Daten aus iRacing werden nur noch einmal statt sechsmal ausgewertet – das vermeidet kurze Lastspitzen bei großen Feldern.
- Einstellungen wie Transparenz und Größe kommen beim Start sicher in jedem Panel an.

## 0.24.1 – 11.10.2026

- **Stint:** zeigt jetzt, die wievielte Runde seit dem Boxenstopp gerade gefahren wird – die erste Runde nach dem Stopp ist „1“ (vorher die abgeschlossenen Runden, eine zu wenig).
- **Boxenstopp-Panel:** Die Zeit für die Boxengasse schwankt während des Rennens nicht mehr. Autos, die in der Box auftauchen (Zurücksetzen, Start aus der Boxengasse), lieferten viel zu kurze Messwerte; die zählen nicht mehr, auch schon gespeicherte nicht.
- **Wertung:** zeigt jetzt alle Fahrer jeder Klasse.
- **Relative und Positions-Panel:** neue Zeile unten mit der Runde („Runde 12 von 30“ bei Rennen über eine Rundenzahl) und der verbleibenden Zeit der Session.
- **Ohne Fahrer im Team** – z. B. nach dem Qualifying oder beim Zuschauen – rechnet dein eigenes iRacing Wertung, Position, Relative, Duell und „Unfall voraus“ weiter. Bist du im Rennen nicht eingeschrieben, folgen die Anzeigen dem Auto, das deine iRacing-Kamera zeigt. Sprit, Reifen und Boxenstopp gibt es weiterhin nur vom Fahrer.

## 0.24.0 – 11.10.2026

- **Monitor-Overlay schneller – vor allem mit Triple-Screens:** Jedes Panel hat jetzt sein eigenes kleines Fenster statt eines großen Fensters über alle Monitore. Das große Fenster konnte iRacing ausbremsen (mit Triple-Screens z. B. nur 60 fps). Panels ohne Inhalt verschwinden ganz.
- Verschieben und Größe ändern wie gewohnt über „Anzeigen verschieben“: das Panel mit der Maus ziehen, die Größe am gelben Griff unten rechts, oben auf „Fertig“ klicken. Deine bisherigen Positionen werden übernommen.

## 0.23.1 – 11.10.2026

- **Relative repariert:** Autos, die noch nicht über die Startlinie gefahren waren (Out-Lap aus der Box, vor dem Start), fehlten – auch das eigene, deshalb anfangs „Noch keine Daten“, später Autos weiter vorn statt der nächsten. Jetzt sind alle dabei.
- **Abstand auf der Strecke** kommt jetzt nur aus den Positionen der Autos – ohne Rundenzähler und Rundenzeit. Er steht damit schon in der ersten Runde und kann an der Box nicht mehr um eine Runde danebenliegen.
- **Duell und Positions-Panel:** Auf derselben Rennrunde zeigen sie jetzt den Abstand auf der Strecke wie iRacings Relative – Ausreißer wie „über 300 s“ für ein Auto direkt hinter dir sind damit weg. Auf einer anderen Runde weiter „+1 R“.
- Nachzügler (blau) und Überrunder (rot) im Relative nur noch im Rennen.
- Die Werte kommen vom PC des Fahrers – sie wirken, sobald dessen StintView 0.23.1 hat.

## 0.23.0 – 11.10.2026

- **Zwei Konfigurationen: Fahren und Zuschauen.** Als Fahrer auf das Nötigste reduzieren, als Spotter mehr sehen – jede Konfiguration hat ihre eigene Ausgabe (Monitor oder VR), Panelauswahl, Größen, Spalten und deren Reihenfolge, Transparenz und Positionen der Panels.
  - **Automatisch:** im Auto gilt „Fahren“, sonst „Zuschauen“ (nach dem Aussteigen mit 5 s Verzögerung, damit ein Reset in der Box nicht hin und her schaltet).
  - **Festhalten:** im StintView-Fenster (Reiter Anzeigen, oben bei Konfiguration), im Menü des Symbols oder mit **Strg+Umschalt+P** (wechselt zur anderen und hält sie fest).
  - **Einstellen:** im Reiter Anzeigen bei „Bearbeiten“ die Konfiguration wählen – alles darunter gilt für diese; „Anzeigen verschieben“ zeigt dabei die gewählte.
  - Deine bisherigen Einstellungen werden beim ersten Start in beide übernommen.
- Der **Stintplaner** ist vorerst aus der App ausgeblendet – er wird noch überarbeitet.

## 0.22.1 – 11.10.2026

- **Spalten auswählen und verschieben – jetzt auch in Relative und Wertung:** im StintView-Fenster unter **Anzeigen** das Panel aufklappen, Spalten an- oder abhaken und die Reihenfolge am Griff ⠿ ziehen – wie beim Positions-Panel.
- **Ziehen der Spalten repariert:** Die Reihenfolge ließ sich mit der Maus nicht ändern – die Zeile kam beim Ziehen nicht mit (auch beim Positions-Panel). Jetzt folgt sie dem Mauszeiger, eine rote Linie zeigt, wo sie landet.
- **Positions-Panel: Klassenfarbe** als schmaler Balken direkt nach der Position – hilfreich bei Nachzüglern und Überrundern aus anderen Klassen. Wer die Spalten schon umsortiert hat, findet sie ebenfalls hinter der Position.
- Website: Bild des Positions-Panels mit der neuen Spalte.

## 0.22.0 – 11.10.2026

- **Neues Panel „Relative“:** die je 5 Autos vor und hinter dir auf der Strecke – alle Klassen, auch in der Box. Ein schmaler Balken in der Klassenfarbe zeigt die Klasse, dazu Position in der Klasse, Nummer, Marke, Flagge, Team (nur in Teamrennen), Fahrer, iRating, Safety Rating und fett der Abstand auf der Strecke: grün vor dir, rot hinter dir. Autos eine Runde oder mehr zurück stehen in blauen Zeilen, Autos eine Runde oder mehr voraus in roten.
- **Neues Panel „Wertung“:** die Wertung nach Klassen, schnellste Klasse zuerst, mit Klassennamen in der Klassenfarbe. In deiner Klasse P1–3 und die Autos um dich herum, in den anderen Klassen P1–3. Mit Rückstand auf den Klassenführenden, schnellster Runde (lila = Klassenbeste), letzter Runde (grün = persönliche Bestzeit), Stint und Reifen.
- Beide Panels im StintView-Fenster unter **Anzeigen** einschalten. Die Daten kommen vom PC des Fahrers – sie erscheinen, sobald dessen StintView 0.22 hat.
- **Alle Schrift in den Panels ist jetzt weiß** – keine graue Schrift mehr.
- Das Pace Car taucht in keiner Liste mehr auf.

## 0.21.1 – 11.10.2026

- **Ruckeln in VR behoben:** Mit gekoppeltem Recenter-Knopf am Lenkrad las StintView jede Meldung des Lenkrads mit (bis zu 1000 pro Sekunde) – das kostete viel Rechenzeit und ließ iRacing ruckeln. Jetzt fragt StintView nur noch den Knopf ab, kaum messbar. Außerdem läuft das nur noch, solange die VR-Anzeigen laufen.
- **Duell-Panel flackerte:** Die Änderung an der Rundenzählung aus 0.21.0 ist zurückgenommen – sie hielt Autos, die aus der Box kamen, für ein paar Sekunden eine Runde zu weit vorn, und das Duell sprang hin und her.
- **Abstände:** Ausreißer wie „über 300 s“ für ein Auto direkt hinter dir werden jetzt abgefangen – passt der Wert überhaupt nicht zum Abstand auf der Strecke, zeigt StintView den Streckenabstand. Solche Fälle schreibt StintView ins Protokoll, damit wir die Ursache finden. Wirkt, sobald der PC des Fahrers 0.21.1 hat.

## 0.21.0 – 10.10.2026

- **Abstände im Duell- und Positions-Panel:** Ein Auto direkt hinter oder vor dir konnte für einen Moment mit fast einer ganzen Rundenzeit erscheinen (z. B. „über 300 s“ auf der Nordschleife), und die Reihenfolge sprang kurz – besonders an Start/Ziel. StintView verfolgt jetzt jedes Auto fortlaufend und lässt sich von kurzen Aussetzern in iRacings Rundenzähler nicht mehr täuschen. Auch der Abstand direkt nach dem Überqueren der Linie stimmt jetzt. Die Werte kommen vom PC des Fahrers – sie wirken, sobald dessen StintView 0.21 hat.
- **Monitor: Größe mit der Maus:** Beim Anzeigen verschieben hat jedes Panel unten rechts einen gelben Griff – daran ziehen macht es größer oder kleiner (50–200 %, gleiche Einstellung wie der Regler „Größe“ im Fenster).
- **VR: Recenter mit iRacing koppeln:** iRacings „Sitzposition zurücksetzen“ dreht nur die iRacing-Sicht, nicht die Panels. Im StintView-Fenster unter Anzeigen (Ausgabe VR) bei „Recenter mit iRacing koppeln“ einmal die Taste bzw. den Lenkradknopf drücken, mit dem du in iRacing zurücksetzt – ab dann richten sich die Panels bei jedem Druck mit aus. iRacing bekommt den Knopf weiterhin normal.

## 0.20.0 – 10.10.2026

- **Funk:** Nachrichten kommen beim Fahrer sofort an – vorher konnten sie sich unter Spiel-Last (besonders in VR) minutenlang stauen und nacheinander nachkommen. Eine neue Nachricht ersetzt die alte sofort, 10 s nach der letzten ist das Panel leer. Wirkt vollständig, sobald der Fahrer-PC und der PC mit dem Team-Server 0.20 haben.
- **Sprit:** Runde 0 – die Einführungsrunde beim fliegenden Start bzw. die paar Meter vom Startplatz zur Linie beim stehenden Start – wird nicht mehr angezeigt und nicht in Durchschnitt und Prognose eingerechnet.
- **Positions-Panel:** neue Spalte **Team** mit dem Teamnamen – nur in Teamrennen, sonst ausgeblendet.

## 0.19.0 – 09.10.2026

- **Positions-Panel – neue Spalten:**
  - **Automarke** als Emblem vor dem Namen (Marken ohne Emblem als Kürzel, z. B. „DAL“ für Dallara).
  - **iR** – iRating des aktuellen Fahrers (2.4k = 2400).
  - **SR** – Lizenzklasse und Safety Rating in iRacings Lizenzfarbe (z. B. „A 3.45“).
  - **Reifen** – aufgezogene Mischung: H Hard, M Medium, S Soft (rot), W Regen (blau).
- **Reihenfolge der Spalten** frei wählbar: im StintView-Fenster unter Anzeigen → Position die Spalten am Griff ⠿ an die gewünschte Stelle ziehen. Jede Spalte lässt sich weiterhin abwählen.
- Die neuen Werte kommen vom PC des Fahrers – sie erscheinen, sobald dessen StintView 0.19 hat.

## 0.18.1 – 09.10.2026

- **Mehrere Monitore / Triple-Screens:** Die Anzeigen am Monitor lassen sich jetzt auf jeden Monitor ziehen, nicht mehr nur auf den Hauptmonitor. Bisherige Positionen bleiben, wo sie waren; liegt ein Panel auf einem Monitor, der nicht mehr angeschlossen ist, wird es ins Bild geholt.
- Website: App-Bild mit aktueller Version.

## 0.18.0 – 09.10.2026

- **Wer selbst fährt, sieht immer sein eigenes Auto** – auch wenn ein Teamkollege gleichzeitig in derselben Session fährt und fürs Team sendet (z. B. zwei Fahrer im selben offenen Training). Vorher zeigten die Anzeigen des zweiten Fahrers das Auto des anderen. Die Kopfzeile sagt dann „Im Team fährt gerade … – hier dein eigenes Auto“; nach dem Aussteigen zeigen die Anzeigen wieder den Teamfahrer.

## 0.17.2 – 09.10.2026

- **Boxenstopp:** Am Monitor brach seit 0.17.1 der Text neben der Stoppdauer um und zerriss die große Sekundenzahl – behoben. „Boxengasse … + Stand …“ steht wieder in einer Zeile, darunter klein „Boxengasse inkl. Anhalten und Anfahren“.
- Website: neue Bilder aller Panels und des StintView-Fensters.

## 0.17.1 – 09.10.2026

- **Duell:** unter den Abständen steht jetzt **Δ Runde** – eure letzte Runde minus die des Gegners, derselbe Wert wie im Positions-Panel (**grün** = ihr wart schneller, **rot** = langsamer). Die bisherige Aussicht („dran in ~2 R“, „zieht weg“ …) wechselte im Rennen zu oft und ist entfallen.
- **Position:** die Spalte „Reifen“ heißt jetzt **Stint** (Runden seit dem Boxenstopp).
- **Boxenstopp:** Abbremsen zum Stellplatz und Anfahren (etwa 2–3 s) zählen jetzt auch bei Durchfahrten ohne Stopp mit, die StintView zur Messung der Boxengasse nutzt (z. B. Durchfahrtsstrafen anderer Autos) – vorher fiel die Boxengassen-Zeit dadurch etwas zu kurz aus. Korrigierte Startwerte für Oschersleben und Imola. Im Panel steht „Boxengasse inkl. Anhalten/Anfahren“.

## 0.17.0 – 09.10.2026

- **Neu: Stintplaner** – im StintView-Fenster, Reiter **Planer** → **Stintplaner öffnen**: Rennen anlegen, Teammitglieder einladen, Verfügbarkeiten eintragen und die Stints mit Fahrer und Spotter automatisch planen lassen. Die Rundenzeiten kommen aus StintView (auch ältere Runden einlesbar); geht der Plan nicht auf, steht dort, woran es liegt.
- **VR:** deutlich weniger Last für das Spiel – die Panels werden nur noch neu gezeichnet und an SteamVR geschickt, wenn sich etwas ändert (vorher bis zu 60 Bilder pro Sekunde, auch ohne neue Daten).
- **Duell:** große Abstände stehen in weißer, fetter Schrift statt grau – in VR besser lesbar.
- **Boxenstopp:** vor jedem Auto steht seine aktuelle Position in der Klasse; Autos auf einer anderen Runde sind farbig hinterlegt – **blau** = Nachzügler, die ihr überrundet, **rot** = Autos, die euch überrunden. (Position und Farben erscheinen, sobald der fahrende PC 0.17 hat.)

## 0.16.0 – 09.10.2026

- Neues Outcast-Endurance-Logo und neuer Schriftzug im Einrichtungsfenster, als App-, Tray- und Installer-Symbol und auf der Website (Kopf, Fuß, Browser-Symbol).
- Website: neue App-Screenshots; Kopfzeile passt sich bei mittleren Fensterbreiten an.

## 0.15.2 – 09.10.2026

- **„Unfall voraus“ zuverlässiger:**
  - Die Warnung blieb manchmal minutenlang stehen, obwohl der Unfall längst vorbei war – behoben.
  - Warnt erst ab etwa 700 m vor dem Fahrer (vorher 1,5 km, also viel zu früh).
  - Autos, die in langsamen Kurven nur neben die Strecke kommen, lösen nicht mehr aus (neben der Strecke zählt erst unter 50 km/h).
  - Das Banner verschwindet mit dem Ende der Warnung (vorher noch 20 s Nachlauf); das gilt auch für „Gelb voraus“.

## 0.15.1 – 08.10.2026

- Textkorrektur im Einrichtungsfenster: „Team-Server läuft auf diesem PC“.

## 0.15.0 – 08.10.2026

- Die Anzeigen funktionieren auch **ohne Team-Server**: Dann zeigen sie die eigenen Daten dieses PCs.
- Ist das Team in einer anderen iRacing-Session als du, zeigen die Anzeigen deine eigene Session statt der des Teams.

## 0.14.0 – 08.10.2026

- **Eigene Ansicht für Training und Qualifying:** offizielle Wertung mit Bestzeit und Abstand (Δ); Duell mit Hochrechnung der laufenden Runde; Boxenstopp-Panel ausgeblendet.
- Duell im Rennen gespiegelt: das Auto zum Überholen links, der Verfolger rechts.
- Duell in Training/Qualifying: Name an fester Stelle, größere Flagge, Nummer und Name.

## 0.13.2 – 06.10.2026

- Neue Option **„Nur wenn iRacing läuft“**: Monitor-Overlay bzw. VR-Panels starten erst, wenn der Simulator läuft.

## 0.13.1 – 03.10.2026

- Standardpositionen der Panels überlappen sich auf einem 1920×1080-Bildschirm nicht mehr.

## 0.13.0 – 03.10.2026

- **Alternativversion „Backseat Racer“** als zweiter Installer im selben Release: gleiche Funktionen, eigener Name, eigenes Logo und eigene Farben, eigene Einstellungen und Updates; parallel zu StintView installierbar und im selben Team nutzbar.
- Website: Testentwurf im Backseat-Racer-Design unter `/beta/`; Bilder der Funktionskarten werden nicht mehr abgeschnitten.

## 0.12.0 – 02.10.2026

- Sprit-Panel: **Sprit bis zum Ziel** im Rennen.

## 0.11.0 – 02.10.2026

- **Funk:** Der Spotter schickt dem Fahrer kurze Ansagen per Knopf oder Tastenkürzel (Strg+Umschalt+1 bis 9); bis zu 12 vorbereitete Nachrichten mit eigener Farbe, dazu freier Text.
- Neue Panels **Funk** und **Nachrichten** (zeigt die neueste Nachricht 10 s lang), neuer Reiter „Funk“ im Fenster.

## 0.10.0 – 02.10.2026

- **Neues Duell-Panel:** Vordermann und Verfolger in Fahrtrichtung, Nähe-Balken und Aussicht („eingeholt in ~N Runden“), Klassennachbarn mit Abstand, optional Autos auf anderen Runden dazwischen.

## 0.9.1 – 02.10.2026

- StintView-Fenster in Reitern: Status, Anzeigen, Boxenstopp, Team, Kürzel.
- Absturz beim Klick auf das Tray-Symbol behoben (seit 0.7.0).

## 0.9.0 – 01.10.2026

- **Englische Oberfläche** wählbar; englische Website mit englischen Screenshots.
- Positions-Panel: Bestzeiten-Rangliste in Training und Qualifying; dort ohne Reifenalter und Rundenzeit-Vergleich.

## 0.8.0 – 01.10.2026

- **Einstellungen pro Panel**; Ausgabe wahlweise Monitor oder VR.
- Positions-Panel: Überrundungen, Abstand als farbige Kachel, größere Zeilen rund ums eigene Auto, Duell-Zeile.
- Sprit-Panel: Balken mit Litern und Veränderung.

## 0.7.0 – 30.09.2026

- **Boxenstopp-Planer:** Dauer des Stopps und Rückkehr-Vorhersage (wo man wieder auf die Strecke kommt); Tankrate und Reihenfolge nach den Regeln der Serie.
- Zeitverlust in der Boxengasse: Startwerte für 10 Strecken und Import aus den eigenen .ibt-Aufzeichnungen per Knopf.
- VR: Ausrichtung zurücksetzen mit Strg+Umschalt+R (auch im Tray-Menü).

## 0.6.1 – 30.09.2026

- Transparenz des Panel-Hintergrunds einstellbar, getrennt für Monitor und VR.

## 0.6.0 – 29.09.2026

- **Positions-Panel:** Reihenfolge auf der Strecke mit Abstand (farbig), Reifenalter, Länderflaggen.
- Übersicht der Tastenkürzel im Fenster und im Tray-Menü.
- Kamera-Knöpfe „Zum Unfall“ und „Zurück“ an fester Stelle (verrutschten vorher unter dem Mauszeiger).

## 0.5.2 – 29.09.2026

- Updates mit einem Klick installieren (statt zweimal neu zu starten).
- Kamerasprung wird geprüft: Erfolg erst, wenn iRacing die Kamera wirklich gewechselt hat; Hinweis, falls iRacing als Administrator läuft.

## 0.5.1 – 29.09.2026

- Im Teamrennen wurde manchmal der falsche Fahrer als aktiv erkannt, und Teamkollegen konnten nicht zum Unfall springen – behoben.

## 0.5.0 – 29.09.2026

- **„Unfall voraus“:** StintView erkennt auf dem PC des Fahrers selbst stehende oder langsame Autos voraus (der iRacing-Spotter-Ruf ist nicht auslesbar); Zuschauer springen per Knopf direkt zu diesem Auto.

## 0.4.0 – 29.09.2026

- **Wetter-Panel:** aktuelle Werte und Veränderungen.
- Anzeigen einzeln ein- und ausschaltbar.

## 0.3.0 – 29.09.2026

- **Zuschauer-Kamera:** Bei Gelb vor dem eigenen Fahrer springt die iRacing-Kamera des Teamkollegen per Knopf zum Unfall („Far Chase“) und wieder zurück.

## 0.2.2 – 29.09.2026

- Anzeigen verschieben funktioniert auch, wenn Strg+Umschalt+O schon von einem anderen Programm belegt ist.

## 0.2.1 – 29.09.2026

- Erste veröffentlichte Version: StintView als Windows-App mit Installer und automatischen Updates – Live-Telemetrie des Teamkollegen im Auto (Lenkung, Gas, Bremse, Sprit, Reifen) als Overlay am Monitor oder in VR, Team-Server, Download-Website mit Anleitung (deutsch/englisch).
- (`v0.2.0` war nur ein Tag ohne Release, der erste Build-Lauf scheiterte.)

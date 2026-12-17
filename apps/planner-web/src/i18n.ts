const labels={
  offline:['Offline · Letzter Abruf vor','Offline · Last fetched'],
  minutes:['Minuten','minutes ago'],
  conflict:['Änderung nicht gespeichert. Bitte den neuen Stand prüfen.','Change not saved. Review the latest data.'],
  version:['Version','Version'],
  login:['Mit Discord anmelden','Sign in with Discord'],join:['Team beitreten','Join team'],
  pair:['Nur eigenen PC koppeln','Pair only your own PC'],ok:['Bestätigt','Confirmed'],
  error:['Aktion fehlgeschlagen. Eingaben und Verbindung prüfen.','Action failed. Check your inputs and connection.'],
  team:['Team','Team'],create:['Team anlegen','Create team'],invite:['Einladungslink erneuern','Rotate invitation link'],
  ban:['Sperren','Ban'],confirm:['Mitglied dauerhaft sperren?','Ban member permanently?'],
  catalog:['Katalogimport · JSON','Catalogue import · JSON'],preview:['Vorschau','Preview'],publish:['Veröffentlichen','Publish'],
  calendar:['Rennkalender','Race calendar'],empty:['Noch keine Termine','No dates yet'],slot:['Startzeit','Start time'],
  copy:['Start übernehmen','Add start'],car:['Fahrzeug','Car'],addCar:['Fahrzeug hinzufügen','Add car'],
  changed:['Geänderter Katalogeintrag','Updated catalogue entry'],name:['Anzeigename','Display name'],
  profile:['Profil speichern','Save profile'],drive:['Fahrstints am Stück','Consecutive driving stints'],
  active:['Aktive Stints am Stück','Consecutive active stints'],spot:['Nur Spotter','Spotter only'],
  windows:['Meine Verfügbarkeit','My availability'],none:['Ohne Zeitfenster bist du nicht verfügbar.','No windows means unavailable.'],
  from:['Von','From'],until:['Bis','Until'],remove:['Entfernen','Remove'],add:['Zeitfenster hinzufügen','Add window'],
  save:['Anmeldung speichern','Save registration'],invalid:['Datum, Uhrzeit und Reihenfolge prüfen.','Check dates, times and order.'],
  roster:['Teilnehmer','Participants'],assign:['Zuordnen','Assign'],open:['Offen','Unassigned'],
  loading:['Wird geladen …','Loading …'],waiting:['Noch kein Team. Öffne deinen Einladungslink.','No team yet. Open your invitation link.'],
  offset:['UTC-Versatz','UTC offset'],cancel:['Abbrechen','Cancel'],saved:['Gespeichert','Saved']
} as const;
export const words=(lang:'de'|'en')=>(key:keyof typeof labels)=>labels[key][lang==='de'?0:1];
export type Translate=ReturnType<typeof words>;

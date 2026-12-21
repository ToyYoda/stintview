export {words,type Translate} from '../../../packages/planner-ui/src/words';

export const pushMessage={de:'Neue Nachricht im Postfach',en:'New message in your inbox'};
const mobile={
  inbox:['Postfach','Inbox'],logout:['Abmelden','Sign out'],arrival:['Dienst beginnt','Duty starts'],
  shift:['Dienst verschoben','Duty rescheduled'],missing:['Check-in fehlt','Missing check-in'],
  early:['Frühere Übernahme angefragt','Earlier handover requested'],read:['Gelesen','Read'],
  mark:['Als gelesen markieren','Mark as read'],queued:['Nur Postfach','Inbox only'],
  sent:['An Push-Dienst übergeben','Submitted to push service'],failed:['Push fehlgeschlagen','Push failed'],
  enable:['Push für dieses Team aktivieren','Enable push for this team'],
  disable:['Push für dieses Team deaktivieren','Disable push for this team'],
  unavailable:['Push nicht verfügbar. Nachrichten bleiben im Postfach.','Push unavailable. Messages remain in the inbox.'],
  enabled:['Push aktiviert','Push enabled'],disabled:['Push deaktiviert','Push disabled'],
  plan:['Zum Einsatzplan','View duty plan'],noMail:['Keine Nachrichten','No messages']
} as const;
export type Mobile=keyof typeof mobile;
export const mobileWords=(key:Mobile)=>mobile[key][document.documentElement.lang==='en'?1:0];

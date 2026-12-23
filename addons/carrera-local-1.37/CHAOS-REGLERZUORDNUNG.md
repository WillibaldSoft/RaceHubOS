# Chaos über die Weichentaste zuordnen

Bei dieser Anlage erkennt der Cockpit-XP-CU-Adapter den Dreifachklick
am Wireless-Regler. Er simuliert einen Druck auf START und meldet die
Regler-ID über die CU an RaceHubOS. Die beiden Meldungen können in
unterschiedlicher Reihenfolge eintreffen.

## Voraussetzungen

- Am Adapter muss die Übermittlung der Sensorgruppe aktiviert sein.
  RaceHubOS wertet für Chaos die Gruppe 3 aus (im Code `sector === 3`).
  Diese Gruppe für den Adapter reservieren. Eine weitere Zeitmessung auf
  demselben Kanal könnte fälschlich als Chaos gewertet werden.
- Der Adapter unterstützt auch Gruppe 2 und Doppelklick. Die Lötjumper
  bestimmen die Auswahl und das Zeitfenster für die Klickfolge.
  Die Wartezeit des Software-Notstopps beginnt erst nach Empfang der ID.
- Die Chaos-Strafe muss für den aktuellen Fahrmodus aktiviert sein.

## Protokoll auswerten

Unter **Einstellungen → Chaos-Diagnose · USB** die Ereignisse prüfen.

| Beobachtung | Bedeutung und nächster Schritt |
| --- | --- |
| Regler-ID und CU-Stopp im Zuordnungsfenster | RaceHubOS ordnet die Strafe zu und programmiert die Geschwindigkeit erst bei Fahrt. |
| CU-Stopp ohne eindeutige ID | Bei einem Abflug den Fahrer während des Stopps manuell auswählen. Ein normaler Druck auf START erfordert keine Strafe. |
| ID ohne CU-Stopp | Bahn prüfen. Der optionale Software-Notstopp kann bei eindeutiger ID und bestätigter Weiterfahrt einmal START senden. START kann auch den Wiederanlauf einleiten. |
| Weder ID noch Stopp | RaceHubOS kann den Klickversuch nicht erkennen. Regler, Funkverbindung und Adapterkonfiguration prüfen. |

## Grenzen der USB-Auswertung

Eine Zeitmessung identifiziert das Fahrzeug am Sensor. Daraus lässt sich
nicht ableiten, wer die Weichentaste gedrückt hat. Ohne die zusätzliche
ID-Meldung kann RaceHubOS aus dem CU-Stopp allein keinen Fahrer bestimmen.

Der Adapter meldet in dieser Konfiguration die erkannte Klickfolge.
RaceHubOS erhält dadurch keine durchgehende Meldung über die Haltedauer
der Taste. Die Reparaturzeit läuft je nach Einstellung ab Boxenaufenthalt
oder erkanntem Tankanstieg in der Box. Sie misst keinen langen Tastendruck.

[Herstellerdokumentation zum Cockpit-XP-CU-Adapter](https://wiki.cockpit-xp.de/dokuwiki/doku.php?id=cockpit-xp%3Ahardware%3Acockpit%3Acuadapter)

## Separater Reparaturstopp

Unter „Reparatur starten“ die Option „Automatisch bei Einfahrt · Tanken erst beim nächsten Stopp“ wählen. Die Reparatur beginnt auch bei vollem Tank. Das Schlagschraubergeräusch ertönt bei aktivierter Boxenakustik zum Reparaturbeginn. Nach dem Countdown ohne Tanken ausfahren. Erst die Ausfahrt gibt die ursprüngliche Geschwindigkeit frei.

Die CU kann die Weichentaste nicht für einzelne Fahrer sperren. Ein gemessener Tankanstieg bis einschließlich der Ausfahrt macht den gesamten Stopp ungültig. Die Reparatur beginnt beim nächsten Besuch von vorn. Auch eine zu kurze Standzeit reicht nicht aus. Eine Lücke von mehr als 1,5 Sekunden zwischen Statusmeldungen unterbricht die Zeitmessung.

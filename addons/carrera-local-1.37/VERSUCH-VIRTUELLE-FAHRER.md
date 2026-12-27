# Virtuelle Fahrer für RaceHubOS 1.37

**Experimenteller Versuch – noch nicht stabil. Keine Freigabe für unbeaufsichtigten Betrieb.**

Dieser Zweig enthält Änderungen am lokalen Carrera-Add-on für den Fröhlichring und die CU 30352 mit Firmware 5339 über USB. Der Integrationszweig enthält auch den lokalen Kern und die Erweiterungen. Das separat erzeugte Mint-27-Archiv enthält die installierten Abhängigkeiten und das Startskript.

## Boxenbelegung und Chaos

Unter „Virtuelle Fahrer“ ein Profil auswählen und „Bei Bedarf tanken“ aktivieren. „Boxenbelegung prüfen“ ist standardmäßig aktiv. Bei einer belegten Box verschiebt der Fahrer die Anfahrt bis zur nächsten Runde. Eine bereits überfahrene Weiche kann die Software nicht zurückstellen.

Bei ausgeschalteter Prüfung bleiben alle Weichen zur zweiten Tankposition geschaltet. Die CU unterscheidet die beiden Plätze nicht. Für diese Einstellung den zweiten Platz für virtuelle Fahrer freihalten. Virtuelle Fahrer warten bei konkurrierenden automatischen Tankanfahrten weiterhin aufeinander. Eine unklare eigene Sensormeldung hat Vorrang.

„Keiner · keine Strafe“ hebt die Zuordnung für den aktuellen Vorfall auf. Frühere Strafen bleiben bestehen. Virtuelle Fahrer können Runden- und Boxenstrafen übernehmen. Für die Boxenstrafe genügt eine bestätigte Ein- und Ausfahrt. Es gibt keine Wartezeit und keine zusätzliche Tastenbestätigung. Ein Tankanstieg macht die Durchfahrt nicht ungültig.

Auch bei regulären Tankstopps gilt ab bestätigter Einfahrt für Handregler höchstens CU-Stufe 4 und für virtuelle Fahrer höchstens Gas 4. Niedrigere Grenzen bleiben erhalten. Virtuelle Fahrer halten zum Tanken mit Gas 0 und fahren nach der Boxenausfahrt zunächst mit höchstens Gas 6 weiter. Gruppe 3 bleibt für Cockpit-XP reserviert.

Nach der endgültigen Zuordnung zu einem virtuellen Fahrer schätzt RaceHubOS die Stelle anhand des letzten Sensors. Die Reduktion gilt von 1,5 Sekunden vor bis 0,25 Sekunden nach der Unterbrechung. Bei den nächsten drei gültigen Passagen sinkt das Gas um bis zu zwei, eine und eine Stufe. Die geschätzte Position kann abweichen. Ein Abflug bleibt möglich.

## Dynamische Fahrweise

Im Fahrerprofil lassen sich Rennen und freies Fahren einzeln aktivieren. Nach der Lernfahrt beginnt der Fahrer bei 14/10/8. Abstand und bis zu fünf gültige Vergleichsrunden beeinflussen das Tempo zwischen 11/8/8 und 15/11/8. Im Angriff wechselt er häufiger die Spur, bei der Verteidigung seltener. Der Schlussspurt beginnt drei Runden vor dem Ziel, bei Zeitrennen anhand der geschätzten Restdistanz.

## Vor dem Test

- Nur auf freier Bahn testen. Die zugeordneten Handregler ausschalten und den CU-Stopp erreichbar halten. Die Zuordnung kann bei Grün automatisch Gas auslösen.
- Bei unbestätigter Reglerfreigabe sofort an der CU mit START stoppen. Falls das Fahrzeug weiterfährt, Bahn ausschalten. ESC/PACE CAR ist kein zuverlässiger Fahrstopp.
- Eine fehlerhafte Sensorfolge kann zur Weiterfahrt mit bis zu Gas 8 führen. Bei fehlendem Tanksignal endet die sensorbasierte Testfahrt nicht nach einer festen Fahrzeit.

## Erprobungsstand

Nach den Lernrunden schalten virtuelle Fahrer die erste Doppelweiche in geeigneten Runden mit 60 % Wahrscheinlichkeit. Bei Tankbedarf bleibt die Weichentaste für alle Weichen gedrückt.

Am Fröhlichring gilt bei Tankbedarf ab der Zwischenzeit maximal Gas 7. Sobald 85 % der kürzesten gelernten zweiten Sektorzeit verstrichen sind, steigt die Bremskraft auf 70 %. Frühestens 4,8 Sekunden nach der Zwischenzeit und bei erreichter Anfahrt gilt maximal Gas 4. Die Position ist zeitlich geschätzt. Erst das Tanksignal löst Gas 0 und 100 % Bremse aus. Vor der Ausfahrt mit maximal Gas 6 wird die Bremskraft zurückgestellt.

Im Zehn-Minuten-Lauf mit Fritz auf Regler 2 wurden 60 Runden und fünf Tankstopps gewertet. Von 6.833 USB-Abfragen ergaben drei eine Zeitüberschreitung und elf eine ungültige Antwort. Alle 14 Wiederholungen waren erfolgreich. Dieser Lauf fand vor der letzten Änderung der Anfahrt statt.

Die abschließende Anfahrt mit Gas 7 und Gas 4 wurde einmal mit Fritz auf Regler 2 bis zum ersten Tankanstieg getestet. Der Fahrer bestätigte die Halteposition. Die Übertragung auf alle sechs Reglerplätze wurde in Softwaretests geprüft. Andere Fahrzeuge, Spuren und USB-Verbindungen können abweichen. Frühere Versuche zeigten auch unbestätigte Reglerfreigaben.

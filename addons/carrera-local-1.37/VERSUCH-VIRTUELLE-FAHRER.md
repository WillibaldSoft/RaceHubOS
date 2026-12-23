# Virtuelle Fahrer für RaceHubOS 1.37

**Experimenteller Versuch – noch nicht stabil. Keine Freigabe für unbeaufsichtigten Betrieb.**

Dieser Zweig enthält Änderungen am lokalen Carrera-Add-on für den Fröhlichring und die CU 30352 mit Firmware 5339 über USB. Er setzt die vorhandene lokale Add-on-Installation voraus und ist kein vollständiges Installationspaket.

## Vor dem Test

- Nur auf freier Bahn testen. Die zugeordneten Handregler ausschalten und den CU-Stopp erreichbar halten. Die Zuordnung kann bei Grün automatisch Gas auslösen.
- Bei unbestätigter Reglerfreigabe sofort an der CU mit START stoppen. Falls das Fahrzeug weiterfährt, Bahn ausschalten. ESC/PACE CAR ist kein zuverlässiger Fahrstopp.
- Eine fehlerhafte Sensorfolge kann zur Weiterfahrt mit bis zu Gas 8 führen. Bei fehlendem Tanksignal endet die sensorbasierte Testfahrt nicht nach einer festen Fahrzeit.

## Erprobungsstand

Nach den Lernrunden schalten virtuelle Fahrer die erste Doppelweiche in geeigneten Runden mit 60 % Wahrscheinlichkeit. Bei Tankbedarf bleibt die Weichentaste für alle Weichen gedrückt.

Am Fröhlichring gilt bei Tankbedarf ab der Zwischenzeit maximal Gas 7. Sobald 85 % der kürzesten gelernten zweiten Sektorzeit verstrichen sind, steigt die Bremskraft auf 70 %. Frühestens 4,8 Sekunden nach der Zwischenzeit und bei erreichter Anfahrt gilt maximal Gas 4. Die Position ist zeitlich geschätzt. Erst das Tanksignal löst Gas 0 und 100 % Bremse aus. Vor der Ausfahrt mit maximal Gas 6 wird die Bremskraft zurückgestellt.

Im Zehn-Minuten-Lauf mit Fritz auf Regler 2 wurden 60 Runden und fünf Tankstopps gewertet. Von 6.833 USB-Abfragen ergaben drei eine Zeitüberschreitung und elf eine ungültige Antwort. Alle 14 Wiederholungen waren erfolgreich. Dieser Lauf fand vor der letzten Änderung der Anfahrt statt.

Die abschließende Anfahrt mit Gas 7 und Gas 4 wurde einmal mit Fritz auf Regler 2 bis zum ersten Tankanstieg getestet. Der Fahrer bestätigte die Halteposition. Die Übertragung auf alle sechs Reglerplätze wurde in Softwaretests geprüft. Andere Fahrzeuge, Spuren und USB-Verbindungen können abweichen. Frühere Versuche zeigten auch unbestätigte Reglerfreigaben.

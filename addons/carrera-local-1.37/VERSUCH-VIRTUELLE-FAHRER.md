# Virtuelle Fahrer für RaceHubOS 1.37

**Experimenteller Versuch – noch nicht stabil. Keine Freigabe für unbeaufsichtigten Betrieb.**

Dieser Zweig enthält Änderungen am lokalen Carrera-Add-on für den Fröhlichring und die CU 30352 mit Firmware 5339 über USB. Er setzt die vorhandene lokale Add-on-Installation voraus und ist kein vollständiges Installationspaket.

## Vor dem Test

- Nur auf freier Bahn testen. Die zugeordneten Handregler ausschalten und den CU-Stopp erreichbar halten. Die Zuordnung kann bei Grün automatisch Gas auslösen.
- Bei unbestätigter Reglerfreigabe sofort an der CU mit START stoppen. Falls das Fahrzeug weiterfährt, Bahn ausschalten. ESC/PACE CAR ist kein zuverlässiger Fahrstopp.
- Eine fehlerhafte Sensorfolge kann zur Weiterfahrt mit bis zu Gas 8 führen. Bei fehlendem Tanksignal endet die sensorbasierte Testfahrt nicht nach einer festen Fahrzeit.

## Erprobungsstand

Die Boxeneinfahrt wird zeitlich geschätzt. Die Bremskraft steigt bei der Anfahrt auf 70 % und beim Tanksignal auf 100 %. Vor der Ausfahrt wird das Bremsprofil zurückgestellt. Der Halt am Tankplatz wurde mit Regler 2 einmal erfolgreich beobachtet. Andere Fahrzeuge und Strecken können abweichen.

Im Fahrbetrieb traten USB-Zeitüberschreitungen und unbestätigte Reglerfreigaben auf. Die zusätzliche Fehlerbehandlung wurde in Softwaretests geprüft. Ein längerer Praxistest steht aus.

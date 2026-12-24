## Automatische USB-Erkennung vom 20.11.2026

USB-Anschlüsse werden alle drei Sekunden geprüft. Neue CU-Kabel werden mit einer
Versionsabfrage samt Prüfsummenprüfung identifiziert und ohne manuelle Suche in der
Geräteauswahl angezeigt. Unbekannte serielle Geräte werden nicht als CU übernommen.
Bei aktivierter Einstellung „Automatisch verbinden“ verbindet sich RaceHubOS mit
der gefundenen CU und speichert den Anschluss. Beim Start wird USB vor der zuletzt
gespeicherten Bluetooth-Adresse geprüft.

Eine aktive Verbindung wird nicht ersetzt. Bewusstes Trennen hält die automatische
Verbindung an; USB-Geräte bleiben sichtbar und können manuell verbunden werden.
Fehlgeschlagene Erkennungsversuche werden frühestens nach 15 Sekunden wiederholt.
Die isolierte Updateprüfung greift nicht auf reale USB-Geräte zu.
Portzugriffsrechte bleiben erforderlich; die Erkennung umgeht keine Linux-Rechte.

## USB-CU-Erweiterung vom 20.11.2026

Das lokale Erweiterungs-Addon ergänzt Bluetooth um kompatible CU-PC-USB-Kabel.
Die Originaldateien des RaceHubOS-Kerns bleiben unverändert. USB ist über
Einstellungen → Control Unit → Gerätesuche auswählbar. Der gespeicherte Anschluss
wird auch für die automatische Wiederverbindung verwendet. Vor dem Wechsel zwischen
USB und Bluetooth die aktuelle Verbindung trennen.

Das Kabel muss am Backend-Rechner angeschlossen sein. Unter Linux benötigt der
Benutzer Lese-/Schreibzugriff auf `/dev/ttyUSB0` (bzw. den erkannten Anschluss).
Ein gewöhnliches USB-Kabel oder USB-Bluetooth-Stick ersetzt kein CU-PC-Kabel.
Bei Bedarf den Treiber des Kabelherstellers installieren. Verwendet werden
19200 Baud, 8N1 und das Carrera-Serialprotokoll.

Hardwareprüfung: Prolific PL2303 erkannt, CU-Version 5339 per USB gelesen.
Die Prüfung sendet keine Start-, Geschwindigkeits- oder Firmwarebefehle.
Sicherung der vorherigen Addon-Dateien: `../../installation/usb-cu-20261120/backup/`.

# Integration vom 20.11.2026: Add-on 1.3.0 / RaceHubOS 1.37.0

Aktiver Streckenplaner: 1.5.1. Die Installation 1.32 bleibt als Rückfall erhalten.
Neue Kernmodule für Dashboard, Profile, Meisterschaftsassistent, Ranglisten und Einstellungen bilden die Grundlage. Maßstabsfilter, Artikelnummern/Katalog, Cockpit, Streckenplaner mit Vorschaubildern und Spurlängen, lokale Sprache, Rennsounds, Warnungen, Zwischenzeiten, Geschwindigkeiten und Tankdaten-Startsperre bleiben erhalten.
Die offizielle Rücksetzbestätigung wird mit unserer CU-Fehlerbehandlung und Doppelaufrufsperre kombiniert. Die neue CU-Auswahl am Start respektiert die Startsperre auch während einer laufenden Verbindung. Rundenhistorien stehen nun für alle Sitzungstypen der neuen Rundenanalyse zur Verfügung.
Die Updateprüfung enthält 19 Pflichtprüfungen: die bisherigen 14 plus Rücksetzbestätigung, CU-Auswahl, Rundenanalyse, echte Planer-Einbettung und lokale Einstellungsgruppen. Der neue Schemaanteil SessionWithdrawal ist in den privaten Prisma-Client übernommen; die lokale Car.serial-Spalte bleibt erhalten. Original-Kerndateien werden weiterhin nicht gepatcht.
Prüfprotokolle und Versionsvergleich: ../../installation/racehubos-update-1.37-20261120/.

Historische Dokumentation (Versionsangaben unten beziehen sich auf frühere Integrationen):

# Lokale Carrera-Erweiterungen für RaceHubOS 1.37.0

Stand: 13.11.2026, Addon 1.2.0. Host: `../../RaceHubOS-1.37`, offizieller Commit `3cda66b4728ecaf1cf8cb07b433e89e8d5f734e4`.

Die vorherige Installation und die ursprünglichen Addons bleiben unter `RaceHubOS-1.27`, `../carrera-local` und `../cu-firmware` erhalten. Das Startskript im Arbeitsverzeichnis wählt die aktive Installation.

Integration: neue Fahrerdivisionen, Fahrzeugkategorien, Bildeditor, Meisterschaftsplanung und Rangliste; lokale Katalogsuche/Artikelnummern, Rennsteuerung, Sprache, Cockpit-Importe, Streckenplaner, Zwischenzeiten, Geschwindigkeit und Boxenhinweise bleiben als Addon erhalten. Die neue Rangliste nutzt die Originalzeilen und ergänzt die lokalen Panels und Geschwindigkeit.

Der private Prisma-Client basiert auf dem aktuellen 1.32-Schema plus `Car.serial`, `CatalogEntry` und `CockpitImportRecord`. Bei der offiziellen Migration wird `Car` neu aufgebaut: die Artikelnummern werden deshalb aus der Sicherung wiederhergestellt. Die ursprünglichen Tabellen und Zähler für Teams werden vom offiziellen Update in Divisionen bzw. berechnete Statistiken überführt. Alte Übersetzungen werden nur als Differenz zur bisherigen Originalversion übernommen.

Integritätsprüfung und Build (Node >=22.13 auf PATH):

```sh
node tools/install.mjs ../../RaceHubOS-1.37 --verify
node tools/install.mjs ../../RaceHubOS-1.37 --build
```

Die Prüfsummen beziehen sich auf `core-1.37.0.sha256.json`. Originaldateien werden nicht gepatcht. Weitere Kernupdates erfordern erneut den Vergleich der Overrides und eine Prüfung des privaten Schemas. Dieses Paket ist ausschließlich für 1.32.0 freigegeben.

Prüfprotokolle, Sicherung und Versionsvergleich: `../../installation/racehubos-update-1.32-20261113/`. Hardware-Rennbetrieb und Firmwareübertragung wurden im Rahmen dieses Updates nicht ausgeführt.

## Nachprüfung vom 13.11.2026, Addon 1.1.1

Wiederhergestellt wurden der Maßstabsfilter im Spaltenkopf (kombinierbar mit Kategorien und Papierkorb, vollständige Optionen unabhängig von der Seitengröße), Schutz gegen verspätete Filter-/Paginierungsantworten, Startsperre bei fehlenden Tankdaten, Bedienleiste oben, Rücksetzabsicherung samt Fehlermeldung, Fahrer-/Autobilder in der Reglerzuordnung sowie deutsche Dezimalbestzeiten in Fahrerkarte und Tabelle. Die neuen 1.32-Komponenten bleiben die Grundlage.

Audit und gezielte Browserprüfungen: `../../installation/racehubos-regressions-20261113/`. 66 ursprüngliche Overrides abgeglichen; 239 zusätzliche lokale Quell-/Legacydateien identisch. Die beiden bereits beim Update gezielt geänderten Quelldateien sind Übersetzungsdifferenzen und die Bildsicherung mit Divisionsbildern.

## Automatische Updateprüfung (1.2.0)

Der normale Desktopstart und die lokale Backend-Serviceerzeugung prüfen eine Freigabe für den konkreten Quell-, Addon- und Produktionsbuildstand. Fehlt sie oder passen die Prüfsummen nicht mehr, wird der Start mit einer Handlungsanweisung angehalten. Bei der laufenden Anwendung erfolgt kein automatisches Beenden wegen einer Dateiänderung.

Die offizielle Updatefunktion wird über `overrides/packages/backend/src/lib/update.js` ergänzt. Nach dem Abrufen von GitHub wird FETCH_HEAD geprüft, bevor der Updater den Arbeitsbaum verändert. Ungeprüfte Versionen sowie geänderte, neue oder entfernte Kernabhängigkeiten halten das Update an. Der geprüfte Commit wird festgehalten; ein zweiter ungeprüfter Download beim anschließenden Zusammenführen wird vermieden. Ein Buildfehler wird nicht durch Deaktivieren der lokalen Erweiterungen übergangen. Die Verhaltenstests müssen vor der Datenbankmigration erfolgreich sein.

Die Tests bauen die Oberfläche aus den aktuellen Quellen neu und legen eine temporäre Installation mit eigener SQLite-Datenbank aus den versionierten Migrationen an. Sie übernehmen keine Renndaten, Geräteadressen oder Addon-Daten. Die automatische CU-Verbindung ist ausgeschaltet; es gibt keine Firmwareübertragung. Workspace-Verknüpfungen zeigen auf die temporären Kernpakete. Auch die Testinstallation muss beide lokalen Addons erfolgreich laden.

Verpflichtende Verhaltenstests: Maßstabsoptionen und Filter, Kategorie-Kombination, Filter leeren, Mehrfachauswahl, Sortierung/Paginierung, Papierkorb, Tankdaten-Startsperre, Zurücksetzen mit Fehlermeldung/Retry und Doppelaufrufsperre, Auswahlbilder mit Ersatzsymbol, deutsche Dezimalbestzeiten, veraltete Filter-/Nachladeantworten, Laden der Addons und die lokale Session-/Simulator-Startsequenz.

Manuell prüfen (Node >=22.13 auf PATH):

```sh
node tools/check-update.mjs ../../RaceHubOS-1.37 --verify
node tools/check-update.mjs ../../RaceHubOS-1.37 --test
node tools/check-update.mjs ../../RaceHubOS-1.37 --ref HEAD
node --test tests/update-guard.test.mjs
```

`--verify` prüft die vorhandene Freigabe, ohne Build oder Verhaltenstests erneut auszuführen. `--test` baut die aktuelle Oberfläche isoliert neu und führt alle Pflichtprüfungen aus. Erst bei Erfolg wird genau dieser getestete Build übernommen und eine neue Freigabe erstellt. Bei Fehlern bleibt der bisherige produktive Build erhalten. `--ref` untersucht einen bereits lokal vorhandenen Git-Verweis und erteilt keine Prüffreigabe. `tools/install.mjs <Host> --build` erzeugt den privaten Prisma-Client und führt anschließend den Build mit dieser vollständigen Prüfung aus.

Berichte liegen unter `<Host>/addons/.data/carrera-local/update-checks/`: `approved.json` ist die Freigabe, `latest.json` das letzte Testergebnis, `latest-target.json` der letzte Zielvergleich; `runs/` enthält Build-, Server-, Browser- und Simulatorprotokolle sowie Screenshots bei Fehlern. Jede Quell- oder Buildänderung macht eine bestehende Freigabe ungültig.

Neue RaceHubOS-Versionen sind bewusst noch nicht automatisch freigegeben. Vor einer Übernahme müssen die betroffenen Overrides, das private Schema, die Versionsprüfungen beider Addons und die Baseline mit dem neuen Kern abgeglichen werden; danach müssen alle Tests bestehen. Es gibt keinen `--force`-Schalter zum Überspringen der Prüfung. Die Prüfsummen sind ein Schutz gegen unbeabsichtigte Änderungen, keine Signatur gegen absichtliche Manipulation.

Benötigt wird ein lokal installiertes Playwright/Chromium. Auf diesem Rechner wird Chromium unter `installation/playwright-browsers` gefunden; alternativ `RACEHUBOS_TEST_BROWSER` setzen. Die Prüfung lädt keinen Browser und keine Testabhängigkeiten automatisch herunter. Ein Hardware-Rennlauf bleibt eine zusätzliche Abnahme.

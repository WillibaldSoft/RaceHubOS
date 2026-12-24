# RaceHubOS 1.37 – Versuch für Linux Mint 27, x86-64

Das Paket enthält Node 22.23.3, die installierten Abhängigkeiten, Carrera Local 1.3.0 mit Streckenplaner, CU-Firmware-Werkstatt, die aktiven Offline-Sprachmodelle, Playwright und eine leere Datenbank mit passender Struktur. Der Programmstand ist an den Prüfsummen erkennbar. Die Versionsnummer des Add-ons allein reicht dafür nicht.

1. Prüfsummen im Verzeichnis der Sicherung mit `sha256sum -c SHA256SUMS` kontrollieren.
2. Programmarchiv in einen **neuen, leeren Ordner** entpacken. Die Unterordner RaceHubOS-1.37, addons und installation zusammen lassen. USB-Zugriff setzt die passenden Benutzerrechte des Rechners voraus.
3. Vor dem Start andere RaceHubOS-Instanzen schließen, Fahrregler abschalten und die Bahn räumen. Im entpackten Verzeichnis `./RaceHubOS-starten.sh --open-browser` ausführen. Das Skript prüft den Programmstand.
4. Über die Datenverwaltung die separate JSON-Sicherung auswählen, Vorschau prüfen und Rücksicherung bestätigen. Ohne diese Datei beginnt das Programm mit einer leeren Datenbank. Die privaten Daten getrennt vom Programm aufbewahren.
5. Profile, Regler, Strecke und CU vor dem ersten Start prüfen. Die Boxenbelegung lässt sich unter Virtuelle Fahrer pro Profil ändern. Bei inaktiver Prüfung muss der zweite Platz für virtuelle Fahrer frei bleiben.

Das Paket setzt die Systembibliotheken der vorhandenen Linux-Installation voraus. Keine Firmwareänderung erforderlich. Keine parallele Fahrt auf zwei Instanzen starten.

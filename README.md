# KFZ Mechanik und Verkauf

Werkstatt-Webseite mit React, Vite und TypeScript. Podman Compose startet den lokalen Stand mit PostgreSQL, Supabase Auth, PostgREST und der Weboberfläche.

## Lokal mit Podman starten

Voraussetzungen sind Podman, ein Compose-Provider mit Unterstützung für `--wait` und Node.js 24 für die lokalen Einstellungen. Unter Windows läuft Podman in einer Linux-VM. Die [Windows-Einrichtung](https://podman-desktop.io/docs/installation/windows-install) beschreibt WSL 2 und Hyper-V. Podman Desktop kann den eigenständigen [Compose-Provider](https://podman-desktop.io/docs/compose/setting-up-compose) unter **Settings → Resources → Compose** installieren.

Mit `podman info` und `podman compose version` prüfen, ob die Podman-Maschine läuft und Compose bereitsteht. Eine vorhandene, gestoppte Maschine startet unter Windows mit `podman machine start`.

```sh
node docker/init-local.mjs
podman compose --env-file .env.docker.local up --build --wait --wait-timeout 240
```

Podman bezieht beim ersten Start die Basis-Images, baut die Anwendungs-Images und wendet die Datenbankmigrationen an. Anschließend sind [Werkstattseite](http://localhost:8080) und [Werkstattverwaltung](http://localhost:8080/admin) am Standardport erreichbar. Die Datenbank und die internen Dienste bleiben im Compose-Netzwerk.

Der Startjob legt das Werkstattkonto mit `WORKSHOP_ADMIN_EMAIL` und dem generierten `WORKSHOP_ADMIN_PASSWORD` aus `.env.docker.local` an. Die Datei enthält ausschließlich Zugangsdaten für die lokale Entwicklung. Git und der Image-Build ignorieren sie. Die dort angegebene E-Mail-Adresse kann vor dem ersten Start angepasst werden.

Besichtigungen sind standardmäßig montags bis sonntags von 08:00 bis 17:00 Uhr buchbar. Pro Tag gibt es 18 Termine à 30 Minuten, der letzte beginnt um 16:30 Uhr. Der öffentliche Kalender zeigt freie, zukünftige Termine innerhalb der nächsten 60 Kalendertage in der Werkstattzeitzone `Europe/Berlin`. Unter **Admin-Login → Terminkalender → Sperre** kann die Werkstatt einzelne Stunden oder mehrere Tage für Urlaub oder Krankheit sperren. Wiederkehrende Abweichungen lassen sich über **Wöchentliche Buchungszeiten** bearbeiten. Beim Update werden die Standardzeiten nur für bisher unkonfigurierte Wochentage ergänzt.

Unter **Fahrzeuginserate → Neues Inserat** Bezeichnung, Preis und Beschreibung eintragen. Erstzulassung, Kilometerstand, Leistung, Kraftstoff und Getriebe sind optional. Bei einem Anhänger lassen sich beispielsweise Achszahl, Gesamtmasse und Ladefläche in der Beschreibung angeben. Zum Veröffentlichen mindestens ein Foto hinzufügen, **Auf der Werkstattseite veröffentlichen** auswählen und speichern. Bis zu acht Fotos sind möglich. Der Browser verkleinert sie vor dem Speichern im PostgreSQL-Volume. Ein Entwurf bleibt intern.

Für lokale Tests legt `node --env-file=.env.docker.local scripts/seed-local-vehicles.mjs` zehn Fahrzeuge und einen zweiachsigen Anhänger mit generierten Beispielbildern im laufenden Bestand an. Das Skript kann erneut ausgeführt werden. Bereits angelegte, bearbeitete oder entfernte Testangebote werden übersprungen.

Jedes öffentliche Inserat hat eine eigene Adresse unter `/fahrzeuge/<id>`. Die Detailseite bietet eine sofort bestätigte Besichtigung des gewählten Fahrzeugs und einen E-Mail-Entwurf mit Fahrzeugbezeichnung und Inseratlink. Die Empfängeradresse steht in `src/workshop.ts` und ist für die lokale Vorschau ein Platzhalter. Bereits bestätigte Termine behalten ihre Fahrzeugbezeichnung, wenn das Inserat umbenannt oder entfernt wird.

Die aktuelle Buchungsmaske übermittelt die Inserat-ID. Ältere Clients können weiterhin mit einer Fahrzeugbezeichnung buchen, wenn sie genau einem veröffentlichten Angebot entspricht. Bei gleichnamigen Angeboten erfolgt die Buchung über die jeweilige Detailseite.

```sh
node --env-file=.env.docker.local docker/check-local.mjs
podman compose --env-file .env.docker.local ps
podman compose --env-file .env.docker.local down
```

Der Verbindungscheck prüft die Weboberfläche, Kalender, Inserate, den Zugriffsschutz und die lokale Admin-Anmeldung. `down` stoppt die Container. PostgreSQL-Daten und Instanzkonfiguration bleiben in den benannten Podman-Volumes gespeichert.

Für einen anderen lokalen Port `LOCAL_PORT` und `LOCAL_URL` in `.env.docker.local` gemeinsam anpassen.

## Frontend separat entwickeln

`pnpm install` installiert die Abhängigkeiten. `pnpm dev` startet die Vite-Vorschau auf Port 5173. Kalender und Inserate nutzen im lokalen Betrieb den Compose-Webdienst. `pnpm build` prüft TypeScript und erstellt `dist`. `pnpm test` wendet die Migrationen auf ein isoliertes PostgreSQL an und prüft Berechtigungen, Inseratpflege und Buchungen.

Werkstattname, Leistungen, Öffnungszeiten und Kontaktangaben sind Beispieldaten in `src/workshop.ts`. Das Werkstattfoto ist ein generiertes Platzhaltermotiv.

## Späterer Betrieb mit Kubernetes und Helm

Das [Helm-Chart](deploy/helm/kfz) enthält die Kubernetes-Ressourcen für PostgreSQL, Auth, PostgREST und die Werkstattseite. Die [Cloud-Anleitung](deploy/README.md) beschreibt die Konfiguration per `.env`, die lokale Vorschau und die Voraussetzungen für einen späteren Rollout.

## Automatisierte Tests

`pnpm test` prüft die Buchungs- und Inseratlogik in einer isolierten Datenbank sowie die Erzeugung der Cloud-Konfiguration mit Testwerten. Der [GitHub-Actions-Workflow](.github/workflows/tests.yml) führt bei jedem Push auch den HTTP-Verbindungscheck und die [Browsertests](e2e/workshop.e2e.mjs) aus. Die Browserläufe verwenden einen eigenen Compose-Stack auf Port 18081 mit separaten Volumes und generierten Zugangsdaten.

```sh
pnpm --dir e2e install --frozen-lockfile
pnpm --dir e2e exec playwright-core install chromium
node docker/init-local.mjs --e2e
podman compose -p kfz-e2e --env-file .env.e2e.local up -d --build --wait --wait-timeout 240
pnpm test:e2e
podman compose -p kfz-e2e --env-file .env.e2e.local down --volumes
```

Die Browsertests prüfen den Admin-Login in der Hauptnavigation der Startseite und eines veröffentlichten Inserats. Auf vier Bildschirmbreiten (320, 390, 851 und 1280 Pixel) muss der Link ohne Scrollen sichtbar sein und das Anmeldeformular öffnen. Weitere Prüfungen decken die Inseratpflege mit Fotoupload, den Mailentwurf mit Inseratlink und die Fahrzeugbesichtigung ab. Für den Buchungskonflikt senden zwei getrennte Browsersitzungen ihre Anfragen für denselben Slot gemeinsam ab und prüfen Bestätigung, Konfliktmeldung und Anzahl gespeicherter Termine.

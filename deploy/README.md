# Cloud-Betrieb vorbereiten

Das Chart betreibt eine Werkstatt pro Namespace. PostgreSQL läuft als einzelne Instanz mit persistentem Speicher für Daten, Fahrzeugfotos und Datenbankkonfiguration. Auth und PostgREST sind über interne Services erreichbar. Der HTTPS-Ingress leitet Anfragen an das Web-Frontend. Dessen Nginx übernimmt auch die bestehenden API-Pfade. Der Init-Container des Web-Deployments wartet auf Auth, wendet offene SQL-Migrationen an und richtet den Werkstattzugang ein. Erst danach startet das Frontend.

## Lokale Vorschau

Die folgenden Befehle gelten ab dem Projektordner. Benötigt werden Node.js 24 und Helm. Kopiere bei der ersten Einrichtung die Vorlage und trage die Werte in `deploy/.env` ein.

```powershell
Copy-Item deploy/.env.example deploy/.env
```

| Variable | Bedeutung |
| --- | --- |
| `PUBLIC_HOST`, `NAMESPACE` | DNS-Name ohne Protokoll und eigener Kubernetes-Namespace. Die internen Service-Namen wie `auth` und `rest` sind fest. |
| `DB_IMAGE`, `MIGRATE_IMAGE`, `WEB_IMAGE` | Vollständige Registry-Referenzen der drei eigenen Images. Pro Version einen neuen Tag oder Digest verwenden. |
| `IMAGE_PULL_SECRET` | Optionaler Name des Registry-Secrets im Ziel-Namespace. |
| `STORAGE_CLASS`, `STORAGE_SIZE` | StorageClass mit ReadWriteOnce und Größe des PVC. Ein leerer Klassenname in der .env verwendet die Cluster-Standardklasse. |
| `INGRESS_CLASS`, `TLS_SECRET`, `INGRESS_ANNOTATIONS` | Ingress-Klasse, Name des TLS-Secrets für den Host und optionale Controller-Annotationen als JSON. Für Fotouploads am Ingress mindestens 9 MiB Requestgröße erlauben. |
| `POSTGRES_PASSWORD`, `AUTH_DB_PASSWORD`, `REST_DB_PASSWORD` | Drei separate zufällige Datenbankpasswörter mit mindestens 16 Zeichen. |
| `JWT_SECRET`, `ANON_KEY_VALID_UNTIL` | Zufälliges Signaturgeheimnis ab 32 Zeichen und Ablaufdatum des öffentlichen API-Schlüssels. Das Skript signiert den Schlüssel für die Rolle `anon`. |
| `WORKSHOP_ADMIN_EMAIL`, `WORKSHOP_ADMIN_PASSWORD` | Zugang für die Ersteinrichtung. Ein bestehendes Konto behält sein Passwort. |

```powershell
node deploy/prepare.mjs
helm lint deploy/helm/kfz --strict -f deploy/generated/values.json
helm template kfz deploy/helm/kfz -f deploy/generated/values.json --output-dir deploy/generated/manifests
```

Damit entstehen lokal die Kubernetes-Manifeste, die Helm-Werte und ein separates Secret-Manifest `deploy/generated/secret.json`. Diese Secret-Datei enthält Zugangsdaten im Klartext. Sie und die Cloud-.env sind von Git und dem Image-Build ausgeschlossen. Die beiden Helm-Befehle benötigen keinen Cluster.

## Für den späteren Rollout

1. Die Dockerfile-Ziele `db`, `migrate` und `web` jeweils als eigenes Image für die Architektur der Cluster-Nodes bauen. Beispielsweise erstellt `podman build --target web -t <WEB_IMAGE> .` das Frontend. Alle drei Images müssen unter den konfigurierten Referenzen für den Cluster verfügbar sein.
2. Namespace, persistenten Speicher, Ingress-Controller, DNS, TLS-Zertifikat und gegebenenfalls das Pull-Secret bereitstellen. Die Werkstatt-Kontaktadresse für Kundenanfragen steht separat in `src/workshop.ts` und muss vor dem Web-Build gesetzt werden.
3. Das Secret aus `deploy/generated/secret.json` im angegebenen Namespace bereitstellen. Anschließend das Chart mit den generierten Werten im selben Namespace installieren. In künftigen Releases müssen geänderte Secrets auch in den betroffenen Pods neu eingelesen werden. Passwörter bestehender Datenbankrollen sind separat mit der Datenbank abzugleichen.
4. Über HTTPS die Startseite, freie Termine, Fahrzeuginserate und die Anmeldung unter `/admin` prüfen. Ein frisches Volume startet mit leerem Fahrzeugbestand und täglichen Buchungszeiten von 08:00 bis 17:00 Uhr. Für die Übernahme lokaler Daten sind ein PostgreSQL-Backup und ein getesteter Restore einschließlich Auth-Konten und Fahrzeugfotos einzuplanen.

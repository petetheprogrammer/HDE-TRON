# HDE-TRON

HDE-TRON is a Django workspace for recording serial numbers and finding past inventory scans. Staff sign in with their own account, enter a serial or scan a label, and search or export their records.

## Features

- Manual entry and USB barcode scanner input.
- Single and continuous camera scanning, plus scanning from a local image.
- Private decoding in the browser for Data Matrix, QR, Code 128, and other common formats.
- Account-scoped history with search, a today filter, pagination, and CSV export.
- Django administration for staff who need to review records across accounts.

## Run locally

Use Python 3.12 or newer. A fresh checkout uses SQLite for local development. The shell commands below use Windows PowerShell.

```powershell
python -m venv .venv
.\.venv\Scripts\python.exe -m pip install -r requirements.txt
.\.venv\Scripts\python.exe manage.py migrate
.\.venv\Scripts\python.exe manage.py createsuperuser
.\.venv\Scripts\python.exe manage.py runserver
```

Open [localhost:8000](http://localhost:8000/) and sign in. On macOS or Linux, use `.venv/bin/python` in place of `.\.venv\Scripts\python.exe`. Copy [`.env.example`](.env.example) to `.env.local` to override local settings. Use `DJANGO_SQLITE_PATH` to select a different local database.

Camera scanning needs HTTPS or localhost and permission to use the camera. Image scanning and manual entry remain available if the camera is unavailable. Decoding uses the native browser detector when it supports the main formats and the bundled [ZXing library](https://github.com/zxing-js/library) otherwise. Camera streams stop when the operator stops scanning, hides the page, or leaves it.

## Production configuration

Set `DJANGO_DEBUG=0`, a fresh `DJANGO_SECRET_KEY`, allowed hosts, and the PostgreSQL settings from [`.env.example`](.env.example). Review any proxy forwarding and trusted origins for the deployed host. The PostgreSQL configuration requires TLS by default.

Run `python manage.py migrate` against the intended database and back it up before upgrading. The inventory migration widens the stored account name and adds a lookup index. It preserves existing records. On a conventional app server, run `python manage.py collectstatic --noinput` before serving requests. The included Vercel entry point uses bundled static sources.

**Credential hygiene.** Earlier commits included local credentials and a database file. Rotate any values that were used and review the public Git history separately before publishing this branch. Keep real environment files and database data outside source control.

## Verify

```powershell
.\.venv\Scripts\python.exe manage.py check
.\.venv\Scripts\python.exe manage.py makemigrations --check --dry-run
.\.venv\Scripts\python.exe manage.py test
```

## Project layout

| Path | Purpose |
| --- | --- |
| [`homepage/`](homepage/) | Inventory forms, model, history, CSV export, and tests. |
| [`mysite/`](mysite/) | Django settings and URL routing. |
| [`templates/`](templates/) and [`static/hde/`](static/hde/) | Shared layout, styles, and the browser scanner. |
| [`loginpage/`](loginpage/) | Django sign-in template and legacy account migrations. |

ZXing 0.23.0 is bundled under its [Apache 2.0 license](static/hde/vendor/ZXING-LICENSE). The distribution bundle is kept locally so it can load without a CDN request.

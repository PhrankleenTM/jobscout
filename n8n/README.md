# n8n on the Oracle VM

Self-hosted n8n orchestrates Job Scout jobs. The browser step stays in
`worker/form-fill.ts`, called from an Execute Command node.

## Install (already done on the VM)

```bash
sudo npm install -g n8n
```

## Run it as a service

```bash
sudo cp n8n/jobscout-n8n.service /etc/systemd/system/
sudo systemctl daemon-reload
sudo systemctl enable --now jobscout-n8n
systemctl status jobscout-n8n
```

The UI listens on `127.0.0.1:5678` only.

## View the UI from your PC

Keep this running in its own terminal, then open <http://localhost:5678>:

```powershell
ssh -i "<your-key>" -N -L 5678:localhost:5678 ubuntu@<vm-ip>
```

The first visit asks you to create the owner account. That account lives on the
VM in `/home/ubuntu/.n8n`.

## Back up

Everything is in `/home/ubuntu/.n8n` (SQLite database, workflows, encrypted
credentials). Copy it somewhere safe; the credential encryption key lives there
too.

## Planned workflows

- `fill-form`: manual trigger, takes a job URL, runs
  `cd /home/ubuntu/jobscout && npx tsx worker/apply-form.ts "<url>"`, then
  branches on `filled` / `email` / `blocked` and sends a Telegram note on failure.
- `scan`: schedule trigger that calls the Job Scout API to enqueue a scan.
- `send`: watches for approved applications and calls the send route.
- `notify`: turns worker failures into Telegram messages.

The VM has ~1 GB RAM, so run one Chromium job at a time.

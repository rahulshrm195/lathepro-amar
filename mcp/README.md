# LathePro MCP server

Lets an AI agent such as **Hermes** price and save LathePro quotes directly, with no
browser. It uses the same formulas and rate card as the LathePro app, and quotes it
saves appear in the app (marked 🤖) with the next `LP-` number.

## Tools

| Tool | What it does |
|---|---|
| `get_rates` | Current wood ₹/CFT per wood type and the lathe rate |
| `calculate_quote` | Price items **without saving** (supports flat or % discount, e.g. B2B 15%) |
| `create_quote` | Save a new quote + customer, returns the LP- number and breakdown |
| `list_quotes` | Recent quotes, or search by number / customer / phone |
| `get_quote` | Full breakdown of one quote (`LP-012`, `12`, or its id) |
| `update_quote` | Change customer, dates, discount, terms or items; totals recalculated |
| `quote_message` | Ready-to-send WhatsApp text (same as the app's button) |
| `quote_pdf` | The quote PDF (or the workshop job sheet), identical to the app's download. Saved on the Hermes machine; returns a `MEDIA:/path` line, which Hermes turns into an attachment on Telegram, WhatsApp and similar apps |
| `find_customers` | Search saved customers |

Pricing: wood = (L×W×T inches ÷ 1728) × wood ₹/CFT; lathe = (L ÷ 12) × W × lathe rate; both × qty. GST extra.

## Setup (once)

**1. Publish the rules.** Copy [`../firestore.rules`](../firestore.rules) into Firebase →
Firestore → Rules → **Publish**. The bot login only works with these rules.

**2. Create the bot login.** In LathePro → **⚙ B2B Admin → AI Assistant Access**: name
`hermes`, press **Generate**, then **Create Bot Login**. Copy the email and password shown
(the password isn't shown again). The bot can read rates and work with your quotes and
customers only, not vendors, bills or your other apps. **Deactivate** cuts it off instantly.

**3. On the Mac (or Linux server) that runs Hermes**, open **Terminal** and run:

```bash
curl -fsSL https://raw.githubusercontent.com/rahulshrm195/lathepro-amar/main/mcp/setup.sh | bash
```

It checks Node.js (20+), downloads this server to `~/lathepro-amar`, asks for the bot
password (hidden), checks the login works, then saves it in `~/.hermes/.env` and adds
`lathepro` to `~/.hermes/config.yaml` (keeping a backup). If the login check fails it
changes nothing.

**4. Restart Hermes** (or type `/reload mcp` in a Hermes chat), then ask e.g.
*"Quote 4 Khair table pillars 30×4×4 for Asha, B2B 15%, and send me the PDF"*.

PDFs are saved in `~/lathepro-pdfs` (`LATHEPRO_PDF_DIR` changes it). PDFs with photos
download them from Firebase Storage, so the Hermes machine needs internet for those.

<details><summary>Manual setup (what the script does)</summary>

```bash
git clone https://github.com/rahulshrm195/lathepro-amar.git ~/lathepro-amar
cd ~/lathepro-amar/mcp && npm install --omit=dev
```

`~/.hermes/.env`:

```
LATHEPRO_EMAIL=hermes@bots.lathepro.appcentrik.in
LATHEPRO_PASSWORD=paste-the-generated-password
```

`~/.hermes/config.yaml` (use the output of `which node` and your real home path):

```yaml
mcp_servers:
  lathepro:
    command: "/opt/homebrew/bin/node"
    args: ["/Users/YOU/lathepro-amar/mcp/server.js"]
    env:
      LATHEPRO_EMAIL: "${LATHEPRO_EMAIL}"
      LATHEPRO_PASSWORD: "${LATHEPRO_PASSWORD}"
      LATHEPRO_BOT_NAME: "hermes"
```

Check the login: `LATHEPRO_EMAIL=… LATHEPRO_PASSWORD=… node ~/lathepro-amar/mcp/server.js --check`
</details>

## Updating

Run the same `curl … | bash` command again (press Enter at the email prompt and paste the
password), then `/reload mcp` in Hermes.

## Testing

`npm test` checks the pricing. The formulas in `lib/calc.js` and the PDF layout in `lib/pdf.js`
are copies of the app's (the PDFs were checked byte-for-byte against the app); if either changes
in the app, change it here too.

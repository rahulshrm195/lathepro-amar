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

**3. Install on the machine that runs Hermes** (Node.js 20 or newer):

```bash
git clone https://github.com/rahulshrm195/lathepro-amar.git ~/lathepro-amar
```

```bash
cd ~/lathepro-amar/mcp && npm install --omit=dev
```

**4. Put the login in `~/.hermes/.env`:**

```
LATHEPRO_EMAIL=hermes@bots.lathepro.appcentrik.in
LATHEPRO_PASSWORD=paste-the-generated-password
```

**5. Add the server to `~/.hermes/config.yaml`** (use your real home path):

```yaml
mcp_servers:
  lathepro:
    command: "node"
    args: ["/home/YOU/lathepro-amar/mcp/server.js"]
    env:
      LATHEPRO_EMAIL: "${LATHEPRO_EMAIL}"
      LATHEPRO_PASSWORD: "${LATHEPRO_PASSWORD}"
      LATHEPRO_BOT_NAME: "hermes"
      # optional: where PDFs are saved (default ~/lathepro-pdfs)
      # LATHEPRO_PDF_DIR: "/home/YOU/lathepro-pdfs"
```

**6. Load it:** run `hermes mcp test lathepro`, or `/reload mcp` inside a Hermes chat.
Then ask e.g. *"Quote 4 Khair table pillars 30×4×4 for Asha, B2B 15%, and send me the PDF"*.

PDFs with photos download them from Firebase Storage, so the Hermes machine needs internet for those.

## Updating

```bash
cd ~/lathepro-amar && git pull && cd mcp && npm install --omit=dev
```

Then `/reload mcp` in Hermes.

## Testing

`npm test` checks the pricing. The formulas in `lib/calc.js` and the PDF layout in `lib/pdf.js`
are copies of the app's (the PDFs were checked byte-for-byte against the app); if either changes
in the app, change it here too.

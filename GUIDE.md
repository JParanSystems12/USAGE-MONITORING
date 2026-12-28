# Guide: JPARAN Monitor

Balikan ito kapag magdadagdag ng client o kapag may lumabas na problema.

## Mga link

Buksan lahat gamit ang **`jonathan@jparan.com`**.

| Ano | Link |
|---|---|
| Dashboard | https://script.google.com/macros/s/AKfycbxrYNrK6onCxIUtNFG9ud8ZePzpCkX3o15uzXSa5veiaUDd-SN42Y-2Id9o3lSo7-Kn2Q/exec |
| Google Sheet (CLIENTS, DAILY, EVENTS) | https://drive.google.com/open?id=11Qt9x83ArwbYuz7NVwYEKGTmezdNJJerCNHDk9W704Y |
| Code ng monitor (Apps Script) | https://script.google.com/d/1CXHrDBzjrf6u6eW4MugNfW5iI5KqHmF-tpoOVJLcqmbBu_7LFEknpCjW/edit |

---

## A. Magdagdag ng bagong client

**Kailangan muna:** naka-deploy na ang CRM ng client, version R54 o mas bago, at nasa `clients.json` na.

### 1. Gumawa ng key
1. Buksan ang **code ng monitor**.
2. Piliin ang file na `setup`, piliin ang function na **`newKey`**, tapos **Run**.
3. Kopyahin ang mahabang text sa Execution log. Ito ang key.

Isang run, isang key. **Bagong key bawat client.**

### 2. Ilagay ang key sa CRM ng client
1. Buksan ang spreadsheet ng client > **Extensions > Apps Script**.
2. **Project Settings** (gear icon) > **Script Properties** sa pinakababa > **Add script property**.
3. Property: `MONITOR_KEY`
4. Value: ang key
5. **Save script properties**. Madalas itong makalimutan.

Hindi na kailangang mag-deploy ulit.

### 3. Magdagdag ng row sa CLIENTS sheet

| Column | Ilalagay | Halimbawa |
|---|---|---|
| `client_id` | Maikli, walang kapareho, huwag nang palitan | `ACME` |
| `name` | Pangalang lalabas sa dashboard at email | `Acme Trading` |
| `account` | Google account na may-ari ng copy | `PROD-1` (jonathan@jparan.com) o `DEV-GMAIL` (engr.jparan@gmail.com) |
| `exec_url` | Apps Script ng client > Deploy > Manage deployments > **Web app URL** | `https://script.google.com/macros/s/.../exec` |
| `script_id` | Apps Script ng client > Project Settings > **Script ID** | |
| `monitor_key` | Ang key sa step 1 | |
| `active` | I-check, **pinakahuli** | ☑ |
| `notes` | Kahit ano, puwedeng blanko | |

Huwag galawin ang `status` hanggang `state_json`. Ang monitor ang nagsusulat doon.

### 4. Subukan
1. Buksan ang **Dashboard** > **Refresh**.
2. I-click ang pangalan ng client > **Check now**.
3. Dapat **Healthy**. Kung hindi, tingnan ang dahilan sa section C.

Zero muna ang requests at prints. Normal ito: simula pa lang ng bilang ang unang check.

---

## B. Iba pang gawain

| Gusto mong gawin | Paano |
|---|---|
| Itigil ang pag-monitor sa client | Alisin ang check sa `active`. Mananatili ang history |
| Umalis na ang client | Alisin ang check sa `active`, tapos burahin ang `MONITOR_KEY` sa CRM nila |
| Palitan ang key | `newKey`, palitan sa CRM ng client **at** sa CLIENTS sheet, tapos Check now |
| Baguhin ang `/exec` link | Palitan ang `exec_url`. Mangyayari lang ito kung "New deployment" ang ginamit imbes na "New version" |
| Mag-release ng bagong CRM version | Itaas ang `APP_VERSION` sa `src/Config.js` ng CRM bago mag-commit |
| Magdagdag ng bagong production account | Ilagay ang limit nito sa `DOC_LIMITS` sa `src/Config.js` ng monitor, tapos section D |

---

## C. Ano ang ibig sabihin ng status

| Status | Ibig sabihin | Email? |
|---|---|---|
| **Healthy** | Sumasagot at walang problema | Wala |
| **Warning** | Gumagana, pero may dapat tingnan | Wala, nasa daily summary lang |
| **Down** | 2 sunod na check na walang tamang sagot | Oo |
| **Error** | Sumasagot, pero hindi mabasa ang spreadsheet o naubos ang prints sa araw na iyon | Oo |
| **Paused** | Naka-pause sa Settings > Developer ng CRM | Wala |
| **Not checked** | Bagong lagay, hindi pa nache-check | Wala |

Isang email kapag nagka-Down o Error, at isa kapag nakabawi. May daily summary tuwing 7–8 AM.

### Mga dahilan at gagawin

| Nakasulat | Gagawin |
|---|---|
| `Key refused...` | Hindi magkapareho ang key sa CRM at sa CLIENTS sheet, o hindi na-Save |
| `exec_url is not an /exec link` | Kopyahin ulit ang Web app URL. Dapat `/exec` ang dulo, hindi `/dev` |
| `The app has no status reply yet (old version)` | I-update ang CRM ng client: `node tools/deploy-clients.js --only <pangalan>` |
| `HTTP 404...` | Mali ang link o na-archive ang deployment |
| `No answer (timeout...)` | Hintayin ang susunod na check. Kung maraming client ang sabay, malamang sa Google o sa account |
| `Google's daily document limit was reached` | Hindi makakapag-print ang lahat ng client ng account na iyon hanggang 24 oras |
| `unexpected error in the last 24 hours` | Dashboard > client > **Google executions**, hanapin ang error sa oras na iyon |
| `sheet ... is 90% full` | CRM > Settings > Developer > Sheet rows > **Add 1,000 rows** |
| `health check failed: ...` | CRM > Settings > Developer > **Health check** para sa detalye |
| `needs ... Run updates` | CRM > Settings > Developer > **Run updates** |

### Kapag "The monitor is not running" o walang daily email
1. Buksan ang **code ng monitor** > **Executions** (kaliwa) at basahin ang error.
2. I-run ulit ang **`setup`**. Gagawin nitong muli ang mga timer, at hindi nito buburahin ang data.
3. I-run ang **`checkAll`**, tapos Refresh sa dashboard.

---

## D. Kapag may binago sa code ng monitor

Sa terminal, sa `USAGE MONITORING` folder:

```powershell
node test.js
clasp --user prod push
```

Kapag `invalid_grant` o `invalid_rapt` ang lumabas, nag-expire ang login. I-run ang `clasp login --user prod`, piliin ang `jonathan@jparan.com`, tapos ulitin ang push.

Kung timer o email lang ang binago, sapat na ang push. Kung may binago sa page, ituloy ito:

Tapos sa Apps Script: **Deploy > Manage deployments > Edit (lapis) > New version > Deploy**. Huwag ang "New deployment", dahil magbabago ang link.

```powershell
git add .
git commit -m "Ano ang binago"
git push
```

---

## E. Mga paalala

- **Huwag i-share ang Google Sheet** at huwag ipadala ang `monitor_key` sa chat o email.
- Panatilihing naka-on ang 2-Step Verification ng `jonathan@jparan.com`.
- Kapag na-suspend ang account na iyon, titigil din ang monitor at walang email na darating.
- CRM pa lang ang puwedeng idagdag. Kailangan muna ng `Monitor.js` ng PO-MONITORING at iba pang app.
- Tinatayang bilang lang ang requests. Mas maaasahan ang prints at errors.

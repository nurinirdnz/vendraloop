# 🚀 VendraLoop

A hardware-free, mobile-first, bilingual (**English & Bahasa Melayu**) web app that helps Malaysian vending machine owners know **when to visit**, **what to buy**, and **which machine needs fixing** — without buying expensive sensors. Built by **Team 6bytestech (UiTM)** for **ILMUcode: Jom Bina Hackathon 2026 (YTL AI Labs)**.

- **Live Web App:** https://vendraloop.vercel.app
- **Live API Docs:** https://vendraloop-backend.onrender.com/docs
- **Pitch Slides (PDF):** https://drive.google.com/file/d/16Gyydh1go2ChVVtkUXscNJEA7xGf76W7/view?usp=sharing
- **Demo Video:** https://drive.google.com/file/d/1sHAJB38oTTlnZPyllwFz5erJ098AWzs-/view?usp=sharing

---

## 📌 Project Overview

**VendraLoop** is a mobile-friendly web application built for Malaysian vending machine owners — from small operators running **1 to 3 machines** to growing teams managing **20+ machines**.

Without live data from the machine, an owner has to guess when to restock. Driving too early wastes petrol and time. Arriving too late means sold-out best-sellers, and shoppers who cannot find an item switch brands or stores and may not come back (Corsten & Gruen, 2003). A fault found late can stop a machine, which is why maintenance research aims to catch failures early (Carvalho et al., 2019). Vending restock systems in the research rely on machines that send live sales data (Poon et al., 2010), and most such technology is built for large firms rather than small ones (Masood & Sonntag, 2020).

**VendraLoop solves this with zero extra hardware:** owners count stock on their phone in 30 seconds (or upload a machine `.DEX` / `.CSV` file), and VendraLoop turns that into clear visit dates, ready-to-send WhatsApp shopping lists, early repair warnings, and combined refill-plus-repair routes with 1-click owner approval.

---

## 🔍 Research Gaps & How VendraLoop Solves Them

**In one line:** existing tools count stock, but no one plans the trip. VendraLoop turns a stock count into the next trip (when to go, what to buy, what to fix) with no extra hardware.

Published work on vending replenishment, demand forecasting and maintenance usually assumes networked machines, sensor data or long, complete sales records. Small owners have none of these. VendraLoop closes four gaps in one hardware-free app:

| Gap | What the research shows | How VendraLoop Solves It |
| :--- | :--- | :--- |
| **1. Hardware & Day-1 Cold-Start Gap** | Vending replenishment systems are built on real-time sales data sent from networked machines (Poon et al., 2010). Most Industry 4.0 and IoT technology is developed for, or by, large firms and is disconnected from the needs of small firms (Masood & Sonntag, 2020). Technology adoption by Malaysian SMEs depends on technological, organisational and environmental factors (Ghobakhloo & Ching, 2019). | Works with **zero hardware** from Day 1 using a 30-second phone stock count and safe starter estimates, then upgrades to trained models once 14+ days of sales exist. |
| **2. Empty-Slot Blind-Spot Gap** | When an item sells out, recorded sales understate true demand, so forecasts built from raw sales are biased low (Conrad, 1976; Nahmias, 1994). Inventory control must correct for this censored demand (Huh et al., 2011). | Captures *"Ran empty earlier?"* flags and predicts busy-day upper ranges using quantile forecasting and profit-vs-spoilage sizing (Arrow et al., 1951; Ke et al., 2017; Koenker & Bassett, 1978; Romano et al., 2019). |
| **3. Separate Refill vs. Repair & Shortage Gap** | Inventory routing research joins restocking with vehicle routing (Coelho et al., 2014), while predictive maintenance is a separate field built on sensor data (Carvalho et al., 2019). Refills and repairs are planned apart, which can mean extra trips. | Combines stockout risk, rule-based `.DEX` fault checks (`1x RELAY-C12`), warehouse shortage splitting, and 2-Opt route ordering (Croes, 1958) into one combined trip. |
| **4. Black-Box AI & Trust Gap** | People stop using an algorithm after they see it make a mistake (Dietvorst et al., 2015), but they keep using imperfect algorithms when they can adjust the result (Dietvorst et al., 2018). | Keeps the owner in control: simple everyday **English & Bahasa Melayu**, 1-tap WhatsApp shopping lists, 1-click owner approval for risky plans, and a permanent history log. |

---

## 🤔 Why Not Just Buy a Smart Vending Machine?

Newer vending machines and add-on telemetry kits can report stock remotely. VendraLoop does not compete with them; it covers what they leave out.

**Already have a machine app?** Many machine apps show what sold and what is left. VendraLoop tells you what to do next:

| What a machine app shows *(example only)* | What VendraLoop tells you *(example only)* |
| :--- | :--- |
| Slot A3 · Milo: 2 left | Visit tomorrow |
| Slot B1 · 100Plus: 0 left | Bring 2 cartons of Milo and 1 carton of 100Plus |
| Sales today: RM 46 | Restock cost: RM 85 |
| | Also fix: slot C2 is stuck |
| *Shows what sold. You still decide when to go and what to buy.* | *Tells you when to go, what to buy and what to fix in one trip.* |

The same comparison is in the app on guest Home and on **How VendraLoop works** (English and Bahasa Melayu), where owners can switch between the two views.

Why this matters:

- **It works on the machines owners already have.** VendraLoop needs no new machine, no add-on kit and no extra hardware, and works with any brand.
- **A smart machine counts stock; VendraLoop plans the visit.** Knowing that slot A3 has 2 items left does not tell an owner which day to go, what to buy within a budget, which repair to combine with a refill, or whether a large order needs approval. VendraLoop is that decision layer.
- **It reads smart machine data too.** Fleet Mode accepts `.DEX` audit files in the EVA Data Transfer Standard (EVA DTS), which carries data from vending machines and payment systems to management software (European Vending and Coffee Service Association [EVA], 2026), and `.CSV` files. A smart machine becomes a better data source for VendraLoop rather than a replacement.
- **One view for a mixed fleet.** EVA DTS exists so that machines from different makers can be read the same way (EVA, 2026). An owner with one new machine and several older ones can manage all of them in one app.
- **It connects people, not only machines.** Customers report problems by scanning a QR sticker, and owners can send a repair request to their repair person on WhatsApp in one tap.

> We do not claim a market share or a typical price for smart machines. In our owner trial (below), 4 of 8 testers said their machine already sends stock levels to their phone, so VendraLoop has to add value beyond a stock count.

---

## 🧪 Real Owner Trial & Tester Feedback

On **7 December 2026**, the owner and staff of a vending machine at **Blok 2, Apartment Anggerik Indah, Shah Alam** tried VendraLoop and answered a short feedback form. Five more testers answered the same form that day. Everyone below agreed that we may quote their answers; we name only the people who agreed to be named.

| Statement (1 = disagree, 5 = agree) | Blok 2 owner & staff (3) | Other testers (5) | All (8) |
| :--- | :---: | :---: | :---: |
| Overall rating of VendraLoop | 5.0 | 4.8 | **4.9 / 5** |
| Updating stock on the phone was easy | 4.3 | 4.8 | **4.6 / 5** |
| The Next visit card helped me decide when to go | 4.7 | 4.6 | **4.6 / 5** |
| The shopping list and Share to WhatsApp were useful | 5.0 | 4.8 | **4.9 / 5** |

- **Would you use VendraLoop for your machine?** 6 said *Yes*, 2 said *Maybe*, none said *No*.
- **Does your machine send stock levels to your phone now?** 4 said *Yes*, 1 said *No*, 3 were *not sure*.

**What we learned**

- **Even owners with a connected machine still react late.** Aznida (Blok 2) visits *"bila mesin inform dah kritikal stock"* (when the machine says stock is critical). A Blok 2 staff member visits *"apabila ada masa lapang"* (when they have free time). Neither plans the visit ahead, which is the gap VendraLoop fills.
- **What testers liked:** Aznida liked *"kiraan stock bal"* (the stock balance count). Najwa liked the *"clean and minimalist"* design. Ad liked the *"demo version so that we can actually know how to use it before sign up"*.
- **What they asked for, and what we are doing about it:**

| Request | Our response |
| :--- | :--- |
| *"Snap bill and system dpt info belian dari bill purchase"*: take a photo of the receipt so the app reads what was bought (Aznida) | Planned: added to the **photo check of the restock** in Future Work |
| Fill in information automatically (Blok 2 staff) | Partly there: Fleet Mode reads machine audit files (`.DEX` / `.CSV`); automatic import is in Future Work |
| Low-stock alerts, daily sales report and weekly sales graph (tester) | Already in the app: low-stock and sold-out alerts under the bell, and Insights with this week vs last week and a 14-day sales chart |
| *"Improve the notifications and make the information easier to understand"* (Najwa); *"too much wording"* (Ad) | Next: shorter screen text and clearer alerts |
| Change prices remotely from the website (tester) | Not planned: VendraLoop does not control the machine itself |

> **Honesty note:** this is a small, early trial (8 people, one day), not a statistical study. The ratings show first impressions, not measured savings. Names are shown only with each person's permission.

---

## ✨ Key Features

- **30-Second Phone Stock Check (Simple Mode)** – Tap `+ / -` to update remaining drinks, flag *"Ran empty earlier?"* so fast-selling drinks are not underestimated (sales stop when a slot is empty, so raw sales understate demand; Conrad, 1976; Nahmias, 1994), and report machine problems in 1 tap.
- **Smart Next-Visit & Restock Plan** – Predicts busy-day demand using lightweight gradient-boosted quantile models (Ke et al., 2017; Koenker & Bassett, 1978) with conformal calibration diagnostics (Romano et al., 2019) and profit-vs-spoilage restock sizing (Arrow et al., 1951), starting safely on starter estimates on Day 1 and showing your next visit date, restock cost (RM), and expected profit (RM).
- **Auto Shopping List & 1-Tap WhatsApp Share** – Groups drinks into whole cartons, highlights slow-moving items worth swapping, lets you tick **Bought / Packed**, and opens a ready-made English or Bahasa Melayu message in WhatsApp.
- **Combined Refill + Repair Routes (Fleet Mode)** – Reads `.DEX` and `.CSV` machine files, spots early cooling or coil faults with exact spare parts (such as `1x RELAY-C12`), bundles nearby repairs onto shorter driving routes refined with 2-Opt route ordering (Croes, 1958) on an interactive Shah Alam map, and prioritizes top-earning sites when warehouse stock is low.
- **Owner-in-Control Approvals & History Log** – Small routine trips (`<= RM 350`) are ready automatically, while risky plans (shortages, repairs, or higher costs) pause in the **Approval Inbox** for 1-click **Approve / Reject** and save to a permanent **Audit Trail**. Letting people adjust or approve an algorithm's output makes them more willing to keep using it (Dietvorst et al., 2018).
- **Alerts When Something Needs You** – VendraLoop raises an alert when a slot is running low or sold out, a customer reports a problem through the machine's QR sticker, a machine needs repair, or a plan is waiting for approval. Alerts show under the bell with an unread count, open the right page in one tap, and clear by themselves once the issue is fixed. Phone alerts (even when the app is closed) are built in and can be turned on in Settings once the deployment's phone-alert keys are set.
- **Bilingual & Transparent** – Works cleanly in **English** and **Bahasa Melayu**, with clear sample labels separating demo simulations from real owner data.
- **Clear Terms & Privacy** – A Terms of Use and Privacy Policy in English and Bahasa Melayu, written with Malaysia's Personal Data Protection Act 2010 (Act 709) in mind. Owners agree when they sign up, and the database keeps a record of each agreement. Details: [docs/LEGAL_CONSENT.md](docs/LEGAL_CONSENT.md).

---

## 📸 App Screens

Screenshots from the live app on a phone, signed in to the demo account. Every machine, sale and price here is **sample data**.

### Simple Mode: count, plan, buy

<table>
  <tr>
    <td align="center" width="33%"><img src="docs/screenshots/machine-slot-grid.png" width="230" alt="Update stock screen: each slot has minus and plus buttons, a Low or Healthy label, and a Ran empty earlier? tick box"><br><b>1. Update stock</b><br>Tap − or + on each slot. Tick <i>Ran empty earlier?</i> when a slot sold out before you came.</td>
    <td align="center" width="33%"><img src="docs/screenshots/home-next-visit.png" width="230" alt="Home Next visit card: which machine to visit today, items to bring, restock cost RM 21.00, expected profit RM 24.00, and a jammed slot to fix"><br><b>2. Next visit</b><br>Which machine to visit and when, what to bring, the cost and expected profit in RM, and what to fix.</td>
    <td align="center" width="33%"><img src="docs/screenshots/restock-list.png" width="230" alt="Restock shopping list with a budget of RM 400, 94 items in 6 cartons, RM 225.60 to pay at the wholesaler, and a Share to WhatsApp button"><br><b>3. Restock list</b><br>Set a budget, see the cartons and the RM total, then share the list to WhatsApp in one tap.</td>
  </tr>
</table>

### Fleet Mode: route, approve, review

<table>
  <tr>
    <td align="center" width="33%"><img src="docs/screenshots/fleet-map.png" width="230" alt="Map of 20 sample machines around Shah Alam, each pin numbered"><br><b>4. Fleet map</b><br>Every machine on one map. Tap a pin to open it in Waze.</td>
    <td align="center" width="33%"><img src="docs/screenshots/fleet-route.png" width="230" alt="Today's route: 10 stops, about 17.6 km; stop 1 needs a refill and a repair for a warm fridge"><br><b>5. Today's route</b><br>Refills and repairs in one trip: the most urgent machine first, then the nearest one next.</td>
    <td align="center" width="33%"><img src="docs/screenshots/approvals.png" width="230" alt="Approval inbox: a refill and repair trip of RM 115.68 waits for the owner's approval, with the cost broken down"><br><b>6. Owner approval</b><br>Bigger or riskier plans wait for the owner, with the cost explained line by line.</td>
  </tr>
</table>

### Insights, bilingual and why VendraLoop

<table>
  <tr>
    <td align="center" width="25%"><img src="docs/screenshots/insights.png" width="200" alt="Sales and stock report: sales and estimated profit for the last 7 full days, items sold, sold-out items, and machines needing attention"><br><b>7. Sales report</b><br>Last 7 full days of sales and profit, and what needs attention.</td>
    <td align="center" width="25%"><img src="docs/screenshots/insights-daily-sales.png" width="200" alt="Bar chart of daily sales in RM for the last 14 days, with the daily average, and a best sellers list"><br><b>8. Daily sales</b><br>14-day sales chart and best sellers across all machines.</td>
    <td align="center" width="25%"><img src="docs/screenshots/home-bahasa-melayu.png" width="200" alt="The Next visit card in Bahasa Melayu: Lawatan seterusnya"><br><b>9. Bahasa Melayu</b><br>One tap switches the whole app between English and BM.</td>
    <td align="center" width="25%"><img src="docs/screenshots/machine-app-compare.png" width="200" alt="Already have a machine app? card comparing what a machine app shows with what VendraLoop tells you"><br><b>10. Already have a machine app?</b><br>Shows owners what VendraLoop adds to their machine's own app.</td>
  </tr>
</table>

---

## 📱 Install on Your Phone

VendraLoop is a web app, so there is nothing to download from the Play Store or App Store. Add it to your home screen and it opens full screen with its own icon, like a normal app.

| Phone | Steps |
| :--- | :--- |
| **Android (Chrome)** | Open **https://vendraloop.vercel.app** in Chrome → tap the **⋮** menu → **Add to Home screen** (or **Install app**) → **Install**. |
| **iPhone (Safari)** | Open **https://vendraloop.vercel.app** in Safari (Chrome on iPhone cannot add it) → tap **Share** → **Add to Home Screen** → **Add**. |

- **Internet needed:** the app does not work offline.
- **Phone alerts on iPhone** work only after VendraLoop is added to the home screen (iOS 16.4 or newer). Turn them on inside the app.
- **Updates are automatic:** each time you open it, you get the latest version.

> **Bahasa Melayu:** **Android:** buka vendraloop.vercel.app dalam Chrome → tekan **⋮** → **Tambah ke skrin utama** → **Pasang**. **iPhone:** buka vendraloop.vercel.app dalam Safari → tekan **Kongsi** → **Tambah ke Skrin Utama** → **Tambah**.

---

## 🛠️ Tech Stack

- **Frontend:** React 19, TypeScript, Vite, Tailwind CSS v4, React Router v7, Leaflet, Recharts, Lucide Icons (hosted on **Vercel**)
- **Backend:** Python 3.11, FastAPI, Pydantic v2, Uvicorn (hosted on **Render**)
- **Forecasting & ML:** LightGBM, Scikit-learn, Pandas, NumPy, Joblib
- **Database & Auth:** Supabase PostgreSQL, Supabase Auth, Row-Level Security (RLS)
- **Other Tools:** GitHub, GitHub Actions CI, Jira, Docker

---

## 🏗️ System Architecture

```mermaid
flowchart LR
    OWNER["Vending Owner (Phone / Laptop)"] --> WEB["Vercel: VendraLoop Web App (EN / BM)"]
    WEB -->|"Sign-in & Private Data (RLS)"| SB["Supabase: Database & Auth"]
    WEB -->|"Forecasts, .DEX, Routes & Approvals"| API["Render: FastAPI Backend"]
    API -->|"Saves Plans, Approvals & History"| SB
```

1. **Web App (Vercel):** Runs on the owner's phone or laptop in English or Bahasa Melayu.
2. **Database & Login (Supabase):** Keeps every owner's machines, stock counts, approvals, and history strictly private to their own account using Row-Level Security (RLS).
3. **Backend Server (Render):** Runs the demand forecaster, `.DEX` / `.CSV` fault checker, Shah Alam route & shortage planner, and approval rules — then saves approved plans and history logs back to Supabase.

For full technical details, see [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) and [ml/MODEL_CARD.md](ml/MODEL_CARD.md).

---

## 🚀 Getting Started

### Prerequisites
- **Node.js** (v20+) and **npm**
- **Python 3.11+**
- **Git**

### Installation

```bash
# 1. Clone the repository
git clone https://github.com/nurinirdnz/vendraloop.git
cd vendraloop

# 2. Start the frontend (apps/web)
cd apps/web
npm install
npm run dev
```

In a second terminal, start the backend API:

```bash
# 3. Start the backend (backend)
cd backend
python -m venv .venv
# Windows: .venv\Scripts\activate  |  macOS/Linux: source .venv/bin/activate
pip install -r requirements.txt
uvicorn app.main:app --reload
```

For environment variables (`.env`), Supabase setup, and test commands, see [docs/DEVELOPMENT_GUIDE.md](docs/DEVELOPMENT_GUIDE.md).

---

## 🔭 Future Work

These are planned next steps, not finished features.

| When | Work | Why |
| :--- | :--- | :--- |
| **Next** | Act on the Blok 2 trial feedback: shorter screen text and clearer alerts | The owner, staff and testers asked for simpler wording and better notifications (see Real Owner Trial above) |
| **Next** | Retrain the sales forecast on Malaysian sales from owners' own stock records | The current model learned from quiet US machines; busy slots use the starter estimate until a new model beats it on held-out days (see [ml/MODEL_CARD.md](ml/MODEL_CARD.md)) |
| **Then** | Read smart machine data automatically | Import audit files from machines that can export them, instead of uploading each file by hand |
| **Then** | Photo check of the restock | Read a photo of the shop receipt (asked for by the Blok 2 owner trial) or of the items bought, and compare it with the shopping list, once enough labelled photos of Malaysian products exist and the model is small enough for free hosting or the phone |
| **Later** | Helpers and drivers | Let an owner share selected machines and routes with a helper, while approvals stay with the owner |
| **Later** | Open to more small operators | Start in Simple Mode and grow into Fleet Mode |

---

## 👥 Team Members (Team `6bytestech` — UiTM)

| Name | Role | LinkedIn |
|---|---|---|
| **Nurin Irdina Safiah Arif Sarjana** | Team Lead — AI/ML & Decision Systems | [nurinirdinaz](https://www.linkedin.com/in/nurinirdinaz) |
| **Nurisha Adilla Binti Mohd Kamarul** | Backend Systems & Operations Optimization Lead | [nurisha-adilla](https://www.linkedin.com/in/nurisha-adilla-9a8930446) |
| **Syafiqah Wahidah Binti Khairolnizam** | Core Mobile Frontend & Auth Lead | [syafiqahwahidah](https://www.linkedin.com/in/syafiqahwahidah) |
| **Siti Nasyitah Binti Mohd Rohizat** | Fleet Map, Insights UI, QA & Demo Video Lead | [nasyitah](https://www.linkedin.com/in/nasyitah-undefined-a02939366) |

---

## 🎯 Hackathon

Developed for **ILMUcode: Jom Bina Hackathon 2026** (organized by YTL AI Labs).

> **Data Honesty Note:** Demo routes, sample `.DEX` files, and the 20-machine Shah Alam fleet preview are clearly marked as **simulated demo data**. Offline forecasting accuracy is measured on real public vending sales from Central New Jersey (Singh, 2022) and kept strictly separate from live Malaysian owner usage.

See [Demo evidence and testing](docs/DEMO_PROOF.md) for our test results, the simulated checks, and the real owner trial results.

---

## 📚 References (APA 7th Edition)

- Arrow, K. J., Harris, T., & Marschak, J. (1951). Optimal inventory policy. *Econometrica*, *19*(3), 250–272. https://doi.org/10.2307/1906813
- Carvalho, T. P., Soares, F. A. A. M. N., Vita, R. O., Francisco, R. da P., Basto, J., & Alcalá, S. G. S. (2019). A systematic literature review of machine learning methods applied to predictive maintenance. *Computers & Industrial Engineering*, *137*, Article 106024. https://doi.org/10.1016/j.cie.2019.106024
- Coelho, L. C., Cordeau, J.-F., & Laporte, G. (2014). Thirty years of inventory routing. *Transportation Science*, *48*(1), 1–19. https://doi.org/10.1287/trsc.2013.0472
- Conrad, S. (1976). Sales data and the estimation of demand. *Operational Research Quarterly*, *27*(1), 123–127. https://doi.org/10.1057/jors.1976.13
- Corsten, D., & Gruen, T. (2003). Desperately seeking shelf availability: An examination of the extent, the causes, and the efforts to address retail out-of-stocks. *International Journal of Retail & Distribution Management*, *31*(12), 605–617. https://doi.org/10.1108/09590550310507731
- Croes, G. A. (1958). A method for solving traveling-salesman problems. *Operations Research*, *6*(6), 791–812. https://doi.org/10.1287/opre.6.6.791
- Dietvorst, B. J., Simmons, J. P., & Massey, C. (2015). Algorithm aversion: People erroneously avoid algorithms after seeing them err. *Journal of Experimental Psychology: General*, *144*(1), 114–126. https://doi.org/10.1037/xge0000033
- Dietvorst, B. J., Simmons, J. P., & Massey, C. (2018). Overcoming algorithm aversion: People will use imperfect algorithms if they can (even slightly) modify them. *Management Science*, *64*(3), 1155–1170. https://doi.org/10.1287/mnsc.2016.2643
- European Vending and Coffee Service Association. (2026, August 21). *Technical & standards*. https://www.vending-europe.eu/activities/technical-standards/
- Ghobakhloo, M., & Ching, N. T. (2019). Adoption of digital technologies of smart manufacturing in SMEs. *Journal of Industrial Information Integration*, *16*, Article 100107. https://doi.org/10.1016/j.jii.2019.100107
- Huh, W. T., Levi, R., Rusmevichientong, P., & Orlin, J. B. (2011). Adaptive data-driven inventory control with censored demand based on Kaplan-Meier estimator. *Operations Research*, *59*(4), 929–941. https://doi.org/10.1287/opre.1100.0906
- Ke, G., Meng, Q., Finley, T., Wang, T., Chen, W., Ma, W., Ye, Q., & Liu, T.-Y. (2017). LightGBM: A highly efficient gradient boosting decision tree. In I. Guyon, U. V. Luxburg, S. Bengio, H. Wallach, R. Fergus, S. Vishwanathan, & R. Garnett (Eds.), *Advances in Neural Information Processing Systems* (Vol. 30, pp. 3146–3154). Curran Associates.
- Koenker, R., & Bassett, G. (1978). Regression quantiles. *Econometrica*, *46*(1), 33–50. https://doi.org/10.2307/1913643
- Masood, T., & Sonntag, P. (2020). Industry 4.0: Adoption challenges and benefits for SMEs. *Computers in Industry*, *121*, Article 103261. https://doi.org/10.1016/j.compind.2020.103261
- Nahmias, S. (1994). Demand estimation in lost sales inventory systems. *Naval Research Logistics*, *41*(6), 739–757. https://doi.org/10.1002/1520-6750(199410)41:6<739::AID-NAV3220410605>3.0.CO;2-A
- Poon, T. C., Choy, K. L., Cheng, C. K., & Lao, S. I. (2010). A real-time replenishment system for vending machine industry. In *Proceedings of the 2010 8th IEEE International Conference on Industrial Informatics* (pp. 209–213). IEEE. https://doi.org/10.1109/INDIN.2010.5549432
- Romano, Y., Patterson, E., & Candès, E. J. (2019). Conformalized quantile regression. In H. Wallach, H. Larochelle, A. Beygelzimer, F. d'Alché-Buc, E. Fox, & R. Garnett (Eds.), *Advances in Neural Information Processing Systems* (Vol. 32, pp. 3543–3553). Curran Associates.
- Singh, A. (2022). *Vending machine sales* [Data set]. Kaggle. https://www.kaggle.com/datasets/awesomeasingh/vending-machine-sales

---

## 📄 License

This project was developed for educational and hackathon purposes.

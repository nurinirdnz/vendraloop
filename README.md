# 🚀 VendraLoop

A hardware-free, mobile-first, bilingual (**English & Bahasa Melayu**) web app that helps Malaysian vending machine owners know **when to visit**, **what to buy**, and **which machine needs fixing** — without buying expensive sensors. Built by **Team 6bytestech (UiTM)** for **ILMUcode: Jom Bina Hackathon 2026 (YTL AI Labs)**.

- **Live Web App:** https://vendraloop.vercel.app
- **Live API Docs:** https://vendraloop-backend.onrender.com/docs

---

## 📌 Project Overview

**VendraLoop** is a mobile-friendly web application built for Malaysian vending machine owners — from small operators running **1 to 3 machines** to growing teams managing **20+ machines**.

Many local vending owners still guess restock trips on paper or WhatsApp. Driving too early wastes petrol and time; arriving too late means empty best-sellers and lost sales — while surprise fridge breakdowns can cost RM 250–300 per emergency repair. Global vending software solves this with costly hardware sensors and USD subscriptions that small owners cannot afford.

**VendraLoop solves this with zero extra hardware:** owners count stock on their phone in 30 seconds (or upload a machine `.DEX` / `.CSV` file), and VendraLoop turns that into clear visit dates, ready-to-send WhatsApp shopping lists, early repair warnings, and combined refill-plus-repair routes with 1-click owner approval.

---

## 🔍 Research Gaps & How VendraLoop Solves Them

Existing vending tools usually solve only one piece of the puzzle and assume expensive IoT sensors. VendraLoop connects all four gaps in one hardware-free app:

| Gap | The Problem Today | How VendraLoop Solves It |
| :--- | :--- | :--- |
| **1. Hardware & Day-1 Cold-Start Gap** | Enterprise tools need costly live sensors and months of sales logs before they can forecast. | Works with **zero hardware** from Day 1 using a 30-second phone stock count and safe starter estimates, then upgrades to trained models once 14+ days of sales exist. |
| **2. Empty-Slot Blind-Spot Gap** | Simple averages see low sales when a popular drink ran empty at 2 PM, causing repeated stockouts. | Captures *"Ran empty earlier?"* flags and predicts busy-day upper ranges using quantile forecasting and profit-vs-spoilage sizing (Arrow et al., 1951; Ke et al., 2017; Koenker & Bassett, 1978; Romano et al., 2019). |
| **3. Separate Refill vs. Repair & Shortage Gap** | Restock routes and machine faults are handled separately, causing double trips and RM 280 emergency breakdowns. | Combines stockout risk, rule-based `.DEX` fault checks (`1x RELAY-C12`), warehouse shortage splitting, and 2-Opt route ordering (Croes, 1958) into one combined trip. |
| **4. Black-Box AI & Trust Gap** | Small Malaysian owners do not trust technical dashboards or bots spending their money automatically. | Uses simple everyday **English & Bahasa Melayu**, 1-tap WhatsApp shopping lists, 1-click owner approval for risky plans, and a permanent history log. |

---

## ✨ Key Features

- **30-Second Phone Stock Check (Simple Mode)** – Tap `+ / -` to update remaining drinks, flag *"Ran empty earlier?"* so fast-selling drinks are not underestimated, and report machine problems in 1 tap.
- **Smart Next-Visit & Restock Plan** – Predicts busy-day demand using lightweight gradient-boosted quantile models (Ke et al., 2017; Koenker & Bassett, 1978) with conformal calibration diagnostics (Romano et al., 2019) and profit-vs-spoilage restock sizing (Arrow et al., 1951), starting safely on starter estimates on Day 1 and showing your next visit date, restock cost (RM), and expected profit (RM).
- **Auto Shopping List & 1-Tap WhatsApp Share** – Groups drinks into whole cartons, highlights slow-moving items worth swapping, lets you tick **Bought / Packed**, and opens a ready-made English or Bahasa Melayu message in WhatsApp.
- **Combined Refill + Repair Routes (Fleet Mode)** – Reads `.DEX` and `.CSV` machine files, spots early cooling or coil faults with exact spare parts (such as `1x RELAY-C12`), bundles nearby repairs onto shorter driving routes refined with 2-Opt route ordering (Croes, 1958) on an interactive Shah Alam map, and prioritizes top-earning sites when warehouse stock is low.
- **Owner-in-Control Approvals & History Log** – Small routine trips (`<= RM 350`) are ready automatically, while risky plans (shortages, repairs, or higher costs) pause in the **Approval Inbox** for 1-click **Approve / Reject** and save to a permanent **Audit Trail**.
- **Bilingual & Transparent** – Works cleanly in **English** and **Bahasa Melayu**, with clear sample labels separating demo simulations from real owner data.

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

## 👥 Team Members (Team `6bytestech` — UiTM)

| Name | Role |
|---|---|
| **Nurin Irdina Safiah Arif Sarjana** | Team Lead — AI/ML & Decision Systems |
| **Nurisha Adilla Binti Mohd Kamarul** | Backend Systems & Operations Optimization Lead |
| **Syafiqah Wahidah Binti Khairolnizam** | Core Mobile Frontend & Auth Lead |
| **Siti Nasyitah Binti Mohd Rohizat** | Fleet Map, Insights UI, QA & Demo Video Lead |

---

## 🎯 Hackathon

Developed for **ILMUcode: Jom Bina Hackathon 2026** (organized by YTL AI Labs).

> **Data Honesty Note:** Demo routes, sample `.DEX` files, and the 20-machine Shah Alam fleet preview are clearly marked as **simulated demo data**. Offline forecasting accuracy is measured on real public vending sales from Central New Jersey (Singh, 2022) and kept strictly separate from live Malaysian owner usage.

### Fleet and Insights integration QA

- A confirmed machine-file save reloads Fleet stock, Today's route and the approval inbox. The upload confirmation reports the file and any confirmed stock changes. Approval history and repair alerts come from fresh reads. Demo file previews remain view-only.
- Benchmark strategy labels are available in English and Bahasa Melayu. Unknown strategies use a general label, and model monitoring shows the release number when available. Simulation and metric-source labels remain visible.
- The final focused Fleet and Insights test run passed 21 tests. Local Chromium checks covered both languages at 375, 768, 1024 and 1440 px, including long names, horizontal overflow, section order, keyboard focus on route links and reduced motion at 768 px. A synthetic file preview and one simulated save exercised the frontend refresh flow. The screenshots and checks use fixtures and serve as internal QA evidence. A live owner session and real Supabase persistence were outside that verification.
- Nurin authorised the frontend polish. This work proceeded without a Jira ticket, so team review should use the branch and commit history for traceability.

---

## 📚 References (APA 7th Edition)

- Arrow, K. J., Harris, T., & Marschak, J. (1951). Optimal inventory policy. *Econometrica*, *19*(3), 250–272. https://doi.org/10.2307/1906813
- Croes, G. A. (1958). A method for solving traveling-salesman problems. *Operations Research*, *6*(6), 791–812. https://doi.org/10.1287/opre.6.6.791
- Ke, G., Meng, Q., Finley, T., Wang, T., Chen, W., Ma, W., Ye, Q., & Liu, T.-Y. (2017). LightGBM: A highly efficient gradient boosting decision tree. In I. Guyon, U. V. Luxburg, S. Bengio, H. Wallach, R. Fergus, S. Vishwanathan, & R. Garnett (Eds.), *Advances in Neural Information Processing Systems* (Vol. 30, pp. 3146–3154). Curran Associates.
- Koenker, R., & Bassett, G. (1978). Regression quantiles. *Econometrica*, *46*(1), 33–50. https://doi.org/10.2307/1913643
- Romano, Y., Patterson, E., & Candès, E. J. (2019). Conformalized quantile regression. In H. Wallach, H. Larochelle, A. Beygelzimer, F. d'Alché-Buc, E. Fox, & R. Garnett (Eds.), *Advances in Neural Information Processing Systems* (Vol. 32, pp. 3543–3553). Curran Associates.
- Singh, A. (2022). *Vending machine sales* [Data set]. Kaggle. https://www.kaggle.com/datasets/awesomeasingh/vending-machine-sales

---

## 📄 License

This project was developed for educational and hackathon purposes.

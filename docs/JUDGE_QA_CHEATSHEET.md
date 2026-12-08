# VendraLoop — Simple Judge Q&A Cheat Sheet

> Easy-to-say, honest answers backed by our real app and test numbers (`https://vendraloop.vercel.app`). Every number below comes from `ml/artifacts/evaluation_report.json` or the backend code. Do not round them up or add new ones.

---

### 1. Why no hardware sensors?
Small Malaysian vending owners (1–5 machines) cannot afford RM 1,000+ per machine for sensors plus monthly US-dollar software fees. VendraLoop works on Day 1 with just a **30-second stock count on their phone**, and also reads standard machine sales files (`.DEX` / `.CSV`) when they grow to 20+ machines.

### 2. How does it work on Day 1 when a new owner has no past sales yet?
For brand-new slots (less than 14 days of sales), VendraLoop uses safe starter estimates based on the drink or snack type and clearly tells the owner it is a starting estimate. Once 14+ days of real sales are saved, it automatically switches to our trained forecasting model.

### 3. Why use this forecasting model instead of a simple 7-day average or ChatGPT?
- A simple 7-day average misses sudden busy days and under-orders whenever a drink sells out early.
- Our small forecasting model (`55 KB`, replies in under a second) guesses both a normal day and a busy day, then balances **profit from selling a drink (RM)** against **the cost of over-packing (RM)**.
- You don't need a heavy chatbot for counting cartons — our model is fast, gives consistent answers, and runs on a free server.

### 4. How much better is the forecast than simple methods?
On the same 73 real test days the model never saw (5 machines, 184 different items, Kaggle New Jersey data):
- **Average miss per item per day:** VendraLoop `0.066` vs 7-day average `0.101` vs same-as-last-week `0.108` — **about 35% smaller miss than the 7-day average**.
- In the "what if we used it?" test, VendraLoop had **the fewest sold-out days (7) and the fewest missed items (8) of all 4 methods**. The 7-day average had 8 and 9. Same-as-last-week had 15 and 29.
- Be honest about the size: against the 7-day average this is **1 fewer sold-out day**, not a huge jump. The bigger win is against "same as last week".

### 5. On Insights, why does "Total miss compared with total sold" show about 99%? Isn't that high?
Most items sell **0 on most days**, so total sales are very small. When you divide the total miss by such a small total, the number looks big for **every** method: same-as-last-week is `161%`, the 7-day average is `152%`, and VendraLoop is `99%`, the lowest of the three. It does **not** mean the app is wrong 99% of the time. It is only useful for comparing methods with each other.

### 6. If VendraLoop has fewer sold-out days, why is its simulated cost higher?
In the simulated test, VendraLoop's total cost is about **RM 365 higher** than the 7-day average (RM 128,470 vs RM 128,105, a 0.3% difference), and it made **2 more visits** (42 vs 40). That is a choice we made on purpose: it packs a little extra to avoid selling out, because an empty machine loses customers who may not come back, and the simulation does not count that. The extra packing can be tuned per owner. We show this result openly on the Insights page instead of hiding it.

### 7. What if a drink sells out at 2 PM? Won't the app think it's a slow seller?
This is a common problem in vending. If Iced Coffee runs out at 2 PM, sales logs only show *"3 sold"*. In VendraLoop, owners simply tap **"Ran empty earlier?"** on that slot, and the app safely adds extra stock (up to `25%` more, never over the slot's physical limit) so it doesn't run empty again.

### 8. Is the fridge/jam warning AI or simple rules?
**Simple rules — and we label it honestly.** Machine files already include standard fault codes (like a fridge warming from `4.2°C` to `7.4°C` or a coil jamming twice). Clear rules match those directly to the right spare part (`1x RELAY-C12` to avoid a `RM 280` emergency callout, or `1x COIL-MOTOR-101` for `RM 85`) with zero guesswork.

### 9. Why are the map lines straight instead of following real roads?
Live road-curve APIs (like Google Maps) cost money or can fail during a demo. Our backend estimates real Shah Alam driving distance (adding a `25%` city-road buffer) and puts up to 20 stops in a short order in a split second at **RM 0** (our test checks it finishes in under 50 milliseconds). Then every stop card and map pin has a **1-tap "Open in Waze"** button, so the driver gets real live traffic directions for free.

### 10. Why doesn't clicking "Approve order" automatically pay suppliers or message drivers?
Malaysian small owners buy stock with cash, DuitNow, and WhatsApp — they do not want an app spending their money without asking. VendraLoop does all the planning, lets small routine trips (`<= RM 350`) pass automatically, pauses risky trips (shortages, repairs, or higher spend) for **1-click owner approval**, saves a locked history record, and gives **1-tap WhatsApp** sharing.

### 11. How do you keep each owner's data private?
Every owner signs in to their own account, and our database (Supabase) locks all 15 app tables so **one owner can never see or change another owner's machines, stock, or approvals**. History logs are locked so nobody can edit or erase past approvals, and no secret keys ever touch the browser. Owners also read and accept our **Terms of Use and Privacy Policy** (English and Bahasa Melayu) before they use their account, and the database saves a record of each acceptance.

### 12. How do you keep demo numbers separate from real proof?
We never mix them:
1. **Real past vending data (Kaggle):** Used only to test how accurate our guesses are.
2. **Sample Shah Alam demo (20 machines):** Clearly badged *"Simulated Demo"* on every screen.
3. **Real Malaysian pilot:** At **Blok 2, Apartment Anggerik Indah, Shah Alam**, kept fully separate from the demo data. On 7 December 2026, the owner and two staff tried the app and rated it 5.0 / 5 overall; all 8 testers that day rated it 4.9 / 5 (6 *Yes*, 2 *Maybe* on using it). These are first impressions from a one-day trial, not measured savings. Details: [DEMO_PROOF.md](DEMO_PROOF.md).

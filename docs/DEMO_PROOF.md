# Demo evidence and testing

## Team test with a test account

Before the owner trial, we tested the three main owner steps with a test account.

| Step | Result |
| --- | --- |
| Update stock | Worked as expected |
| Next visit | Worked as expected |
| Share to WhatsApp | Worked as expected |

No problems were found in these three steps.

## Real owner trial at Blok 2

On **7 December 2026**, the owner and two staff of the vending machine at Blok 2, Apartment Anggerik Indah, Shah Alam, tried the app and answered our owner feedback form. Five other testers answered the same form that day. Each person chose whether we may quote them, with or without their name.

| Evidence | Result |
| --- | --- |
| Trial date | 7 December 2026 |
| Session screenshot and machine photo | Not added yet |
| Owner quote | Aznida (agreed to be named): visits *"bila mesin inform dah kritikal stock"* (when the machine says stock is critical); liked *"kiraan stock bal"* (the stock balance count); asked for *"snap bill and system dpt info belian dari bill purchase"* (read purchases from a photo of the receipt) |
| Ratings | Blok 2 (3 people): overall 5.0/5; stock update 4.3/5; Next visit 4.7/5; shopping list and WhatsApp 5.0/5; would use it: 2 Yes, 1 Maybe. All 8 testers: overall 4.9/5; 6 Yes, 2 Maybe |

The two Blok 2 staff agreed to be quoted only without their names. These ratings are first impressions from a small one-day trial, not measured savings.

## Simulated demo data

The sample `.DEX` files, example routes and the 20-machine Shah Alam demo fleet use simulated data. Demo file previews are view-only.

## Fleet and Insights testing (simulated data)

- Saving a machine file reloads Fleet stock, Today's route and the approval inbox. The upload confirmation shows the file and the stock changes. Approval history and repair alerts are read fresh each time.
- Strategy labels on Insights work in English and Bahasa Melayu. An unknown strategy shows a general label, and the forecast release number shows when available. Simulation and data-source labels stay visible.
- 21 automated Fleet and Insights tests passed. Browser checks covered both languages at 375, 768, 1024 and 1440 px screen widths: long names, sideways scrolling, section order, keyboard focus on route links, and reduced motion.
- One sample file preview and one simulated save tested the screen refresh. These checks ran on a local copy of the app with test data; live owner sign-in and saving to the live database were not part of them.

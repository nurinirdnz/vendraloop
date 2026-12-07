import type { LanguageCode } from "../../i18n/LanguageContext";

export const LEGAL_EMAIL = "6bytestech@gmail.com";
export const TERMS_PATH = "/terms-of-use";
export const PRIVACY_PATH = "/privacy-policy";
export const PROPOSED_EFFECTIVE_DATE = "2026-12-07";

// Keep these identifiers in sync with the active release in Supabase.
export const TERMS_VERSION = "2.0";
export const PRIVACY_VERSION = "2.0";
export const TRAINING_VERSION = "1.0";

export type LegalDocument = "terms" | "privacy";

interface Section {
  title: string;
  body: string;
}

export const legalDocuments: Record<LanguageCode, Record<LegalDocument, readonly Section[]>> = {
  en: {
    terms: [
      {
        title: "Who provides the service",
        body: "VendraLoop — Team 6bytestech (UiTM) provides these tools for vending machine owners and authorised operators. VendraLoop is currently a university hackathon project. It supports stock counts, machine audit imports, repair tracking, visit and restock planning, customer reports and internal approval decisions.",
      },
      {
        title: "Accounts and authorised use",
        body: "Use a private owner account only if you can enter these terms under applicable law. If you act for a business, make sure it has authorised you to manage its machines and records. Provide accurate information, keep your sign-in details private and contact us promptly if you suspect unauthorised access. Protect your QR reporting links and replace them if they are misused.",
      },
      {
        title: "Acceptable use",
        body: "Use VendraLoop lawfully. Only submit data or files you are allowed to use, including details about your customers and workers. Keep unnecessary personal information out of notes and uploads. Do not send malicious files, false reports or spam, disrupt the service, bypass safeguards or try to access another account.",
      },
      {
        title: "Your records and commercial information",
        body: "You retain the rights you have in the stock, sales, costs and other business records you submit. You allow us and our providers to process them to run, protect and support your account, subject to the Privacy Policy. We limit access to non-public business records to people and providers who need it for those purposes or where disclosure is required by law. Optional shared model training requires a separate choice.",
      },
      {
        title: "Recommendations and costs",
        body: "Forecasts, visit dates, expected sales, profit and repair costs are estimates based on the information available. Check quantities, prices, routes and machine conditions before acting. Follow manufacturer guidance and use qualified help for repairs where appropriate. An approval in VendraLoop records an internal decision. You arrange and pay for orders and repairs yourself.",
      },
      {
        title: "External services and intellectual property",
        body: "Map information and links to Waze or WhatsApp help with planning and sharing. Those providers set their own terms and privacy practices. Confirm the destination and check what will be shared. VendraLoop branding and software remain subject to their owners’ rights. Separate licences apply to third-party and open-source components.",
      },
      {
        title: "Availability and account closure",
        body: "Features may change or be unavailable during maintenance or technical issues. Keep copies of important business records. We may restrict access where reasonably necessary for security, unlawful use or material breach, and give notice where practical and permitted. To stop using the service or request account deletion, email the contact below.",
      },
      {
        title: "Responsibility and governing law",
        body: "To the extent permitted by Malaysian law, VendraLoop is not responsible for losses caused by relying solely on estimates, inaccurate information you supply or services provided independently by third parties. These terms are governed by Malaysian law. Nothing here limits liability or rights that cannot lawfully be limited.",
      },
      {
        title: "Changes and contact",
        body: "We display the version and date of these terms. We may ask account holders to agree again before continuing when required terms change. You can review both documents, sign out or contact us about these terms at the address below.",
      },
    ],
    privacy: [
      {
        title: "Who handles your information",
        body: "VendraLoop — Team 6bytestech (UiTM) is the project operator name used in this draft. Contact 6bytestech@gmail.com to ask about your personal information, make a request or raise a concern.",
      },
      {
        title: "Accounts, records and their sources",
        body: "Your email and password go to Supabase Auth when you register or sign in. We record your accepted document versions, the acceptance time and any separate training choice. You or authorised operators supply machine names, locations, stock counts, costs and repair details. Stock updates and audit imports can create sales, restock and machine problem records. We also record decisions, activity history and alert preferences.",
      },
      {
        title: "Why we use this information",
        body: "We use these details to set up and secure accounts, provide requested features, calculate recommendations, deliver alerts, investigate problems and handle rights requests. We process information to provide the service you request, where law requires it, or with permission where required. Keep submitted records accurate and include personal information only when needed.",
      },
      {
        title: "What you can choose to provide",
        body: "Email and sign-in credentials are required for a private owner account. Without them you can still use public pages and any available shared sample account. Machine and stock details are needed for recommendations about those machines. Exact location is optional. Omitting it may limit mapping and directions. Phone alerts and future shared model training are optional.",
      },
      {
        title: "Customer reports from QR stickers",
        body: "Customers may report a machine problem without an account. The report category and any note go to the machine owner. A phone number is optional and is passed to the owner only with permission for follow-up. Closing the report clears the phone number from that report. Leave out payment card numbers and other details the owner does not need.",
      },
      {
        title: "Machine audits and business forecasts",
        body: "Audit files are sent to the application server for parsing. When you save an import, we keep a summary and may update stock or add machine issues. We use recent sales, stock, capacity and cost information to estimate demand and provide recommendations for your account. We may record prediction details to check how forecasting works. Summary figures derived from forecasting activity are used to monitor the service.",
      },
      {
        title: "Optional shared model training",
        body: "The current model was trained offline on a public historical vending sales dataset. Ordinary use does not retrain it. You may separately allow future use of your stock and sales records to improve shared forecasting models. The choice is off by default. You can withdraw it in Settings or contact us for help. Turning it off stops future eligibility for that use and leaves your account and forecasts available. The project currently has no owner-data training export or retraining job.",
      },
      {
        title: "Who helps us provide the service",
        body: "Supabase provides sign-in and database services, Vercel hosts the website and Render runs the application server. They may process device, connection and technical details to deliver and protect the service. OpenStreetMap services provide map tiles and location lookup. Google serves website fonts. If you turn on phone alerts, your browser’s push service receives information needed for delivery. We may also disclose information as required by law.",
      },
      {
        title: "Links you choose to open",
        body: "If you open Waze, the link passes the selected destination. If you open WhatsApp, the link can pass a prepared shopping list or a follow-up message and the number you choose to contact. Check the details before sharing. These services handle information under their own privacy policies.",
      },
      {
        title: "International processing",
        body: "Our infrastructure providers may process or store information outside Malaysia. Where applicable, transfers are subject to the requirements of Malaysian personal data law. You can ask us about the providers and safeguards relevant to your information.",
      },
      {
        title: "Browser storage and security",
        body: "We use browser storage to keep your sign-in session and certain local settings, stock drafts and shopping-list choices. Clearing site data can remove those local details and sign you out. We use sign-in and database access controls to limit private records to their authorised accounts. Protect access to shared devices and report security concerns promptly.",
      },
      {
        title: "Keeping and removing information",
        body: "We keep information for as long as needed to operate the service, handle requests or meet applicable obligations. The time needed depends on the record and may include a period for backup removal or legal retention. To request closure or deletion of your account, email us. We may verify your identity and explain which records can be removed and any applicable exceptions.",
      },
      {
        title: "Your rights, complaints and changes",
        body: "Email us to ask for access, correction, applicable portability, limits on processing or withdrawal of consent. Tell us which account or report your request concerns, without sending passwords or unnecessary personal information. You may also contact Malaysia’s Personal Data Protection Commissioner. We display the version of this policy and will bring material changes to account holders’ attention as appropriate.",
      },
    ],
  },
  ms: {
    terms: [
      {
        title: "Penyedia perkhidmatan",
        body: "VendraLoop — Team 6bytestech (UiTM) menyediakan fungsi ini untuk pemilik mesin layan diri dan pengendali yang diberi kuasa. VendraLoop kini ialah projek hackathon universiti. Fungsinya merangkumi kiraan stok, import audit mesin, rekod pembaikan, perancangan lawatan dan pembelian stok, laporan pelanggan serta keputusan kelulusan dalaman.",
      },
      {
        title: "Akaun dan penggunaan yang dibenarkan",
        body: "Gunakan akaun pemilik persendirian hanya jika anda boleh menerima terma ini di sisi undang-undang. Jika anda mewakili perniagaan, pastikan anda diberi kuasa untuk mengurus mesin dan rekodnya. Berikan maklumat yang tepat, rahsiakan butiran log masuk dan hubungi kami segera jika anda mengesyaki akses tanpa kebenaran. Lindungi pautan laporan QR anda dan gantikannya jika disalahgunakan.",
      },
      {
        title: "Penggunaan yang wajar",
        body: "Gunakan VendraLoop secara sah. Hantar hanya data atau fail yang anda dibenarkan gunakan, termasuk butiran pelanggan dan pekerja. Elakkan memasukkan maklumat peribadi yang tidak diperlukan dalam nota atau fail. Jangan hantar fail berbahaya, laporan palsu atau spam, ganggu perkhidmatan, pintas langkah keselamatan atau cuba mengakses akaun orang lain.",
      },
      {
        title: "Rekod dan maklumat perniagaan anda",
        body: "Hak anda terhadap rekod stok, jualan, kos dan rekod perniagaan lain yang anda hantar kekal milik anda. Anda membenarkan kami dan penyedia perkhidmatan kami memprosesnya untuk mengendalikan, melindungi dan menyokong akaun anda, tertakluk pada Dasar Privasi. Akses kepada rekod perniagaan yang tidak terbuka kepada umum dihadkan kepada pihak yang memerlukannya bagi tujuan tersebut atau apabila dikehendaki oleh undang-undang. Latihan model bersama memerlukan pilihan berasingan.",
      },
      {
        title: "Cadangan dan kos",
        body: "Ramalan, tarikh lawatan, jangkaan jualan, keuntungan dan kos pembaikan ialah anggaran berdasarkan maklumat yang ada. Semak kuantiti, harga, laluan dan keadaan mesin sebelum bertindak. Ikut panduan pengilang dan dapatkan bantuan yang berkelayakan untuk pembaikan jika perlu. Kelulusan dalam VendraLoop merekodkan keputusan dalaman. Anda menguruskan dan membayar sendiri pesanan dan pembaikan.",
      },
      {
        title: "Perkhidmatan luar dan harta intelek",
        body: "Peta serta pautan Waze atau WhatsApp membantu anda merancang dan berkongsi maklumat. Penyedia itu menetapkan terma dan amalan privasi masing-masing. Sahkan destinasi dan semak maklumat yang akan dikongsi. Jenama dan perisian VendraLoop tertakluk pada hak pemiliknya. Lesen berasingan terpakai kepada komponen pihak ketiga dan sumber terbuka.",
      },
      {
        title: "Ketersediaan dan penutupan akaun",
        body: "Fungsi mungkin berubah atau tidak tersedia semasa penyelenggaraan atau masalah teknikal. Simpan salinan rekod perniagaan penting. Kami boleh mengehadkan akses jika munasabah dan perlu atas sebab keselamatan, penggunaan yang menyalahi undang-undang atau pelanggaran serius, dengan notis apabila praktikal dan dibenarkan. Untuk berhenti menggunakan perkhidmatan atau meminta pemadaman akaun, e-mel kami melalui alamat di bawah.",
      },
      {
        title: "Tanggungjawab dan undang-undang yang terpakai",
        body: "Setakat dibenarkan undang-undang Malaysia, VendraLoop tidak bertanggungjawab terhadap kerugian akibat bergantung sepenuhnya pada anggaran, maklumat tidak tepat yang anda berikan atau perkhidmatan pihak ketiga yang beroperasi secara bebas. Terma ini tertakluk pada undang-undang Malaysia. Terma ini tidak mengehadkan liabiliti atau hak yang tidak boleh dihadkan di sisi undang-undang.",
      },
      {
        title: "Perubahan dan hubungan",
        body: "Kami memaparkan versi dan tarikh terma ini. Kami mungkin meminta pemilik akaun bersetuju semula sebelum meneruskan penggunaan apabila terma wajib berubah. Anda boleh menyemak kedua-dua dokumen, log keluar atau menghubungi kami mengenai terma ini melalui alamat di bawah.",
      },
    ],
    privacy: [
      {
        title: "Pihak yang mengendalikan maklumat anda",
        body: "VendraLoop — Team 6bytestech (UiTM) ialah nama pengendali projek yang digunakan dalam draf ini. E-mel 6bytestech@gmail.com untuk bertanya tentang maklumat peribadi anda, mengemukakan permintaan atau membuat aduan.",
      },
      {
        title: "Akaun, rekod dan sumbernya",
        body: "E-mel dan kata laluan anda dihantar ke Supabase Auth apabila anda mendaftar atau log masuk. Kami merekod versi dokumen yang anda persetujui, masa persetujuan dan pilihan latihan model yang berasingan. Anda atau pengendali yang diberi kuasa memberikan nama mesin, lokasi, kiraan stok, kos dan butiran pembaikan. Kemas kini stok dan import audit boleh menghasilkan rekod jualan, penambahan stok dan masalah mesin. Kami juga merekod keputusan, sejarah aktiviti dan tetapan makluman.",
      },
      {
        title: "Tujuan maklumat digunakan",
        body: "Kami menggunakan butiran ini untuk membuka dan melindungi akaun, menyediakan fungsi yang diminta, mengira cadangan, menghantar makluman, menyiasat masalah dan mengurus permintaan berkaitan hak anda. Kami memproses maklumat untuk menyediakan perkhidmatan yang anda minta, apabila diwajibkan undang-undang atau dengan kebenaran apabila diperlukan. Pastikan rekod tepat dan sertakan maklumat peribadi hanya apabila perlu.",
      },
      {
        title: "Maklumat yang wajib dan pilihan",
        body: "E-mel dan butiran log masuk diperlukan untuk akaun pemilik persendirian. Tanpanya, anda masih boleh menggunakan halaman awam atau akaun contoh yang tersedia. Butiran mesin dan stok diperlukan untuk menghasilkan cadangan bagi mesin tersebut. Lokasi tepat adalah pilihan. Jika tidak diberikan, fungsi peta dan pandu arah mungkin terhad. Makluman telefon dan latihan model bersama pada masa hadapan adalah pilihan.",
      },
      {
        title: "Laporan pelanggan melalui pelekat QR",
        body: "Pelanggan boleh melaporkan masalah mesin tanpa akaun. Kategori laporan dan sebarang nota dihantar kepada pemilik mesin. Nombor telefon adalah pilihan dan disampaikan kepada pemilik hanya dengan kebenaran untuk tindakan susulan. Apabila laporan ditutup, nombor itu dipadam daripada laporan. Jangan masukkan nombor kad pembayaran atau butiran lain yang tidak diperlukan oleh pemilik.",
      },
      {
        title: "Audit mesin dan ramalan perniagaan",
        body: "Fail audit dihantar ke pelayan aplikasi untuk dibaca. Apabila anda menyimpan hasil import, kami menyimpan ringkasan dan mungkin mengemas kini stok atau menambah rekod masalah mesin. Kami menggunakan jualan terkini, stok, kapasiti dan maklumat kos untuk menganggarkan permintaan serta menghasilkan cadangan untuk akaun anda. Kami mungkin merekod butiran ramalan untuk menyemak prestasinya. Ringkasan aktiviti ramalan digunakan untuk memantau perkhidmatan.",
      },
      {
        title: "Latihan model bersama secara pilihan",
        body: "Model semasa dilatih secara berasingan dengan set data awam jualan mesin layan diri terdahulu. Penggunaan biasa tidak melatih semula model. Anda boleh membenarkan penggunaan rekod stok dan jualan pada masa hadapan untuk menambah baik model ramalan bersama. Pilihan ini dimatikan secara lalai. Anda boleh menarik balik kebenaran dalam Tetapan atau menghubungi kami. Penarikan balik menghentikan kelayakan rekod untuk kegunaan tersebut pada masa hadapan. Akaun dan ramalan anda masih boleh digunakan. Buat masa ini, projek ini tiada proses eksport data pemilik atau latihan semula untuk tujuan tersebut.",
      },
      {
        title: "Pihak yang membantu menyediakan perkhidmatan",
        body: "Supabase menyediakan log masuk dan pangkalan data, Vercel mengehos laman web dan Render menjalankan pelayan aplikasi. Penyedia ini mungkin memproses butiran peranti, sambungan dan maklumat teknikal untuk menyediakan serta melindungi perkhidmatan. Perkhidmatan OpenStreetMap menyediakan paparan peta dan carian lokasi. Google membekalkan fon laman web. Jika anda menghidupkan makluman telefon, perkhidmatan makluman pelayar menerima maklumat yang diperlukan untuk penghantaran. Kami juga mungkin mendedahkan maklumat apabila dikehendaki undang-undang.",
      },
      {
        title: "Pautan yang anda pilih untuk dibuka",
        body: "Jika anda membuka Waze, pautan menghantar destinasi yang dipilih. Jika anda membuka WhatsApp, pautan boleh menghantar senarai belian yang disediakan atau mesej susulan dan nombor yang anda pilih untuk hubungi. Semak butiran sebelum berkongsi. Perkhidmatan itu mengendalikan maklumat mengikut dasar privasi masing-masing.",
      },
      {
        title: "Pemprosesan di luar Malaysia",
        body: "Penyedia infrastruktur kami mungkin memproses atau menyimpan maklumat di luar Malaysia. Jika berkenaan, pemindahan tertakluk pada keperluan undang-undang perlindungan data peribadi Malaysia. Anda boleh bertanya tentang penyedia dan langkah perlindungan yang berkaitan dengan maklumat anda.",
      },
      {
        title: "Storan pelayar dan keselamatan",
        body: "Kami menggunakan storan pelayar untuk mengekalkan sesi log masuk serta beberapa tetapan setempat, draf stok dan pilihan senarai belian. Memadamkan data laman boleh memadamkan maklumat setempat itu dan menyebabkan anda log keluar. Kami menggunakan kawalan log masuk dan pangkalan data untuk mengehadkan akses kepada rekod persendirian. Lindungi akses pada peranti yang dikongsi dan laporkan kebimbangan keselamatan dengan segera.",
      },
      {
        title: "Penyimpanan dan pemadaman maklumat",
        body: "Kami menyimpan maklumat selama diperlukan untuk mengendalikan perkhidmatan, mengurus permintaan atau memenuhi kewajipan yang berkenaan. Tempohnya bergantung pada jenis rekod dan mungkin mengambil kira tempoh pemadaman sandaran atau penyimpanan atas sebab undang-undang. Untuk meminta penutupan atau pemadaman akaun, e-mel kami. Kami mungkin mengesahkan identiti anda dan menerangkan rekod yang boleh dipadamkan serta sebarang pengecualian.",
      },
      {
        title: "Hak, aduan dan perubahan",
        body: "E-mel kami untuk meminta akses, pembetulan, kemudahalihan jika berkenaan, had pemprosesan atau penarikan balik persetujuan. Nyatakan akaun atau laporan yang terlibat tanpa menghantar kata laluan atau maklumat peribadi yang tidak diperlukan. Anda juga boleh menghubungi Pesuruhjaya Perlindungan Data Peribadi Malaysia. Kami memaparkan versi dasar ini dan akan memaklumkan perubahan penting kepada pemilik akaun apabila berkenaan.",
      },
    ],
  },
};

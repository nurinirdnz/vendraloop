import type { LanguageCode } from "../../i18n/LanguageContext";

export const LEGAL_EMAIL = "6bytestech@gmail.com";
export const TERMS_PATH = "/terms-of-use";
export const PRIVACY_PATH = "/privacy-policy";

// Keep these identifiers in sync with the active release in Supabase.
export const TERMS_VERSION = "1.0";
export const PRIVACY_VERSION = "1.0";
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
        title: "Using VendraLoop",
        body: "Team 6bytestech provides VendraLoop to help vending machine owners record stock, plan visits, review machine problems and manage restocking. The service includes a read-only sample account for exploring the app.",
      },
      {
        title: "Your account and records",
        body: "Keep your sign-in details private. Use the service only for machines and records you are authorised to manage. Supply accurate information and check that you have permission to upload audit files or enter another person's details. Do not misuse customer reporting links, disrupt the service or try to access someone else's account.",
      },
      {
        title: "Recommendations and approvals",
        body: "Visit dates, demand, costs and profit are estimates. Check stock, prices, routes and repair needs before acting. An approval records a decision in VendraLoop. You arrange and pay for purchases and repairs yourself.",
      },
      {
        title: "Changes and your choices",
        body: "We may update these terms as the service changes. We show the current version before asking you to accept it. You can read the documents and sign out without accepting. Your choice about optional model training is separate from using the service. These terms do not limit rights that apply under law.",
      },
    ],
    privacy: [
      {
        title: "Who looks after your information",
        body: "VendraLoop is operated by Team 6bytestech. Use the email below to ask about your personal information, request a change or make a complaint.",
      },
      {
        title: "Information we collect and why",
        body: "We use the email and sign-in information you provide to create and protect your account. We record the legal versions you accept, the time of acceptance and any separate training choice. Machines, locations, stock counts, sales, purchase costs, repair notes, audit files and decisions you enter or generate are used for the owner tools, recommendations and activity history. Our service providers may process connection and device details to deliver and protect the service.",
      },
      {
        title: "Customer reports and optional information",
        body: "A vending customer can report a problem without an account. The machine owner receives the category and any note provided. A phone number is optional and is shared with the owner for follow-up only with the customer's permission. Closing a report clears the phone number from the report. A sign-in email is required for a private owner account. Without it you can still read public pages or use any available shared demo.",
      },
      {
        title: "Forecasting and optional training",
        body: "VendraLoop uses recent sales and stock information to estimate demand and recommend visits for your machines. It may record prediction details for monitoring and evaluation. The current model is trained offline using a public sales dataset, and normal use of the app does not retrain it. You can separately allow future training on stock and sales records from your account. This choice is off by default and you can change it in Settings. Declining or withdrawing it does not affect ordinary service or forecasts for your account.",
      },
      {
        title: "Who may receive information",
        body: "We use Supabase for sign-in and database services, Vercel for the website and Render for the application server. These services may handle information outside Malaysia. Mapping services receive the information needed to show maps or look up locations. When you open Waze or WhatsApp, the selected destination or prepared message is passed to that service. If you enable phone alerts, your browser's push service helps deliver them. Other disclosures may be made where required by law.",
      },
      {
        title: "Keeping information and exercising your rights",
        body: "We keep information as needed to provide the service, handle privacy requests and meet applicable obligations. Email us to request access or correction, withdraw consent for optional processing, ask us to limit processing or request portability where applicable. You can also raise a concern with Malaysia's Personal Data Protection Commissioner.",
      },
    ],
  },
  ms: {
    terms: [
      {
        title: "Menggunakan VendraLoop",
        body: "Pasukan 6bytestech menyediakan VendraLoop untuk membantu pemilik mesin layan diri merekod stok, merancang lawatan, menyemak masalah mesin dan mengurus penambahan stok. Akaun contoh untuk tontonan sahaja disediakan supaya anda boleh mencuba aplikasi.",
      },
      {
        title: "Akaun dan rekod anda",
        body: "Rahsiakan butiran log masuk anda. Gunakan perkhidmatan ini hanya untuk mesin dan rekod yang anda dibenarkan uruskan. Berikan maklumat yang tepat dan pastikan anda mendapat kebenaran untuk memuat naik fail audit atau memasukkan butiran orang lain. Jangan salah guna pautan laporan pelanggan, ganggu perkhidmatan atau cuba mengakses akaun orang lain.",
      },
      {
        title: "Cadangan dan kelulusan",
        body: "Tarikh lawatan, permintaan, kos dan keuntungan adalah anggaran. Semak stok, harga, laluan dan keperluan pembaikan sebelum bertindak. Kelulusan merekodkan keputusan dalam VendraLoop. Anda menguruskan dan membayar sendiri pembelian dan pembaikan.",
      },
      {
        title: "Perubahan dan pilihan anda",
        body: "Kami boleh mengemas kini terma ini apabila perkhidmatan berubah. Kami memaparkan versi semasa sebelum meminta persetujuan anda. Anda boleh membaca dokumen dan log keluar tanpa bersetuju. Pilihan tentang latihan model adalah berasingan daripada penggunaan perkhidmatan. Terma ini tidak mengehadkan hak anda di sisi undang-undang.",
      },
    ],
    privacy: [
      {
        title: "Pihak yang mengurus maklumat anda",
        body: "VendraLoop dikendalikan oleh pasukan 6bytestech. Gunakan e-mel di bawah untuk bertanya tentang maklumat peribadi anda, meminta pembetulan atau membuat aduan.",
      },
      {
        title: "Maklumat yang kami kumpul dan tujuannya",
        body: "Kami menggunakan e-mel dan maklumat log masuk yang anda berikan untuk membuka dan melindungi akaun anda. Kami merekod versi dokumen yang anda persetujui, masa persetujuan dan pilihan latihan model yang berasingan. Maklumat mesin, lokasi, kiraan stok, jualan, kos pembelian, nota pembaikan, fail audit dan keputusan digunakan untuk menyediakan fungsi pemilik, cadangan dan sejarah aktiviti. Penyedia perkhidmatan kami mungkin memproses maklumat sambungan dan peranti untuk menyediakan dan melindungi perkhidmatan.",
      },
      {
        title: "Laporan pelanggan dan maklumat pilihan",
        body: "Pelanggan boleh melaporkan masalah mesin tanpa akaun. Pemilik mesin menerima kategori dan nota yang diberikan. Nombor telefon adalah pilihan dan hanya dikongsi dengan pemilik untuk tindakan susulan dengan kebenaran pelanggan. Apabila laporan ditutup, nombor itu dipadam daripada laporan. E-mel log masuk diperlukan untuk akaun pemilik persendirian. Tanpanya, anda masih boleh membaca halaman awam atau menggunakan akaun contoh yang tersedia.",
      },
      {
        title: "Ramalan dan latihan pilihan",
        body: "VendraLoop menggunakan maklumat jualan dan stok terkini untuk menganggarkan permintaan dan mencadangkan lawatan ke mesin anda. Butiran ramalan mungkin direkod untuk pemantauan dan penilaian. Model semasa dilatih secara berasingan menggunakan set data jualan awam. Penggunaan aplikasi tidak melatih semula model itu. Anda boleh memberi kebenaran berasingan untuk latihan pada masa hadapan menggunakan rekod stok dan jualan akaun anda. Pilihan ini dimatikan secara lalai dan boleh diubah dalam Tetapan. Menolak atau menarik balik kebenaran tidak menjejaskan perkhidmatan biasa atau ramalan untuk akaun anda.",
      },
      {
        title: "Pihak yang mungkin menerima maklumat",
        body: "Kami menggunakan Supabase untuk log masuk dan pangkalan data, Vercel untuk laman web dan Render untuk pelayan aplikasi. Perkhidmatan ini mungkin mengendalikan maklumat di luar Malaysia. Perkhidmatan peta menerima maklumat yang diperlukan untuk memaparkan peta atau mencari lokasi. Apabila anda membuka Waze atau WhatsApp, destinasi yang dipilih atau mesej yang disediakan dihantar kepada perkhidmatan itu. Jika anda menghidupkan makluman telefon, perkhidmatan makluman pelayar membantu menghantarnya. Maklumat juga boleh didedahkan apabila undang-undang menghendakinya.",
      },
      {
        title: "Penyimpanan maklumat dan hak anda",
        body: "Kami menyimpan maklumat selama diperlukan untuk menyediakan perkhidmatan, mengurus permintaan privasi dan memenuhi kewajipan yang berkenaan. E-mel kami untuk memohon akses atau pembetulan, menarik balik persetujuan bagi pemprosesan pilihan, meminta pemprosesan dihadkan atau memohon kemudahalihan data jika berkenaan. Anda juga boleh mengemukakan kebimbangan kepada Pesuruhjaya Perlindungan Data Peribadi Malaysia.",
      },
    ],
  },
};

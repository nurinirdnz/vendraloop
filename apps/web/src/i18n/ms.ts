import type { TranslationDictionary } from "./en";

/** Natural Bahasa Melayu copy aligned 1-to-1 with every English key. */
export const ms: TranslationDictionary = {
  appName: "VendraLoop",
  appSubtitle: "Ruang kerja operasi mesin layan diri",
  nav: {
    home: "Utama",
    machines: "Mesin",
    shopping: "Senarai stok",
    insights: "Laporan",
    fleet: "Armada",
    settings: "Tetapan",
    primaryLabel: "Navigasi utama",
    mobileLabel: "Navigasi mudah alih",
  },
  language: {
    label: "Bahasa",
    switchToMs: "Bahasa Melayu",
    switchToEn: "English",
  },
  home: {
    title: "Rancang setiap lawatan mesin dengan angka yang jelas",
    subtitle:
      "Semak status sambungan pelayan, kesediaan akaun, dan uji anggaran tambah stok dalam Ringgit Malaysia sebelum menambah semua mesin anda.",
  },
  health: {
    title: "Sambungan pelayan",
    checking: "Menyemak sambungan ke pelayan VendraLoop...",
    connected: "Disambung",
    degraded: "Perlu perhatian",
    offline: "Tidak disambung",
    refresh: "Semak sambungan",
    versionLabel: "Versi API",
    environmentLabel: "Persekitaran",
    databaseLabel: "Pangkalan data",
    modelLabel: "Model ramalan",
    statusReady: "Sedia",
    statusUnconfigured: "Belum ditetapkan",
    statusDegraded: "Perlu perhatian",
  },
  auth: {
    title: "Akaun pemilik",
    configuredNote:
      "Log masuk Supabase telah ditetapkan. Skrin akaun pemilik akan disambungkan pada fasa seterusnya.",
    unconfiguredNote:
      "Log masuk akaun belum ditetapkan. Masukkan VITE_SUPABASE_URL dan VITE_SUPABASE_ANON_KEY dalam apps/web/.env apabila projek Supabase anda sedia.",
    statusConfigured: "Ditetapkan",
    statusUnconfigured: "Mod pratonton tempatan",
  },
  decision: {
    title: "Uji anggaran tambah stok",
    sampleBadge: "Data slot contoh",
    sampleNotice:
      "Data contoh untuk menguji sambungan ramalan langsung — gantikan dengan slot mesin sebenar selepas akaun ditetapkan.",
    stockLabel: "Stok semasa (unit)",
    stockHelper: "Masukkan antara 0 hingga 20 unit untuk slot contoh Kopi Ais.",
    stockError: "Masukkan nombor bulat antara 0 hingga 20 unit.",
    emptyFlagLabel: "Slot ini habis stok sebelum tamat hari",
    submitButton: "Semak pelan tambah stok",
    loading: "Menyediakan pelan tambah stok anda...",
    nextVisitLabel: "Cadangan lawatan seterusnya",
    restockQtyLabel: "Cadangan tambah stok",
    costLabel: "Anggaran kos tambah stok",
    regretLabel: "Anggaran risiko jualan terlepas",
    modeColdStart: "Anggaran permulaan (sejarah terhad)",
    modeMl: "Model ramalan terlatih",
    unitsSuffix: "unit",
  },
  machines: {
    title: "Mesin layan diri anda",
    emptyTitle: "Tiada mesin ditambah lagi",
    emptyDescription:
      "Sambungkan projek Supabase anda di Tetapan untuk menambah mesin, mengemas kini stok slot, dan merekod sejarah tambah stok.",
    emptyAction: "Buka tetapan",
  },
  shopping: {
    title: "Senarai belian tambah stok",
    emptyTitle: "Tiada item dalam senarai tambah stok",
    emptyDescription:
      "Selepas mesin dan kiraan slot anda disimpan, VendraLoop akan mengumpulkan bilangan karton serta anggaran kos RM di sini.",
    emptyAction: "Semak mesin",
  },
  insights: {
    title: "Laporan stok dan keuntungan",
    emptyTitle: "Tiada rekod jualan lagi",
    emptyDescription:
      "Perbandingan ketepatan ramalan, trend keuntungan, dan amaran item perlahan akan dipaparkan di sini selepas rekod jualan dimuat naik.",
    emptyAction: "Ke halaman utama",
  },
  fleet: {
    title: "Peta dan laluan armada",
    emptyTitle: "Paparan armada belum sedia",
    emptyDescription:
      "Peta mesin anda dan laluan gabungan isi semula serta pembaikan akan dipaparkan di sini apabila anda mengurus dua mesin atau lebih.",
    emptyAction: "Ke halaman utama",
  },
  settings: {
    title: "Tetapan ruang kerja",
    languageSectionTitle: "Bahasa paparan",
    languageSectionHelp: "Tukar semua label, amaran, dan mesej antara Bahasa Inggeris dan Bahasa Melayu.",
    envSectionTitle: "Ringkasan sambungan",
    apiEndpointLabel: "Alamat API pelayan",
    supabaseStatusLabel: "Klien Supabase",
  },
  notFound: {
    title: "Kami tidak dapat mencari halaman tersebut",
    description: "Pautan mungkin sudah berubah atau halaman telah dialihkan.",
    backHome: "Kembali ke utama",
  },
  errors: {
    boundaryTitle: "Skrin ini menghadapi masalah tidak dijangka",
    boundaryDescription: "Muat semula halaman untuk terus menggunakan VendraLoop.",
    retry: "Cuba lagi",
  },
  footer: {
    note: "Sistem asas VendraLoop — ruang kerja operasi mesin layan diri Malaysia.",
  },
};

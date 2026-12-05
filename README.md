# Gusti Grafis — Aplikasi Kasir & Manajemen Percetakan

Aplikasi web statis untuk kasir (POS) dan manajemen operasional percetakan (produk, pesanan/SPK, pelanggan, supplier, kulakan, laporan keuangan, cetak struk/invoice, serta dukungan tema & sinkronisasi Supabase opsional).

## Struktur Proyek

```text
.
├── index.html        # Halaman utama aplikasi
├── css/
│   └── styles.css    # Token tema dan styling kustom
├── js/
│   └── app.js        # Logika aplikasi POS & manajemen percetakan
├── .nojekyll         # Menonaktifkan pemrosesan Jekyll di GitHub Pages
├── .gitignore
└── README.md
```

## Menjalankan Secara Lokal

Karena aplikasi ini bersifat statis (HTML, CSS, dan JavaScript tanpa build step), Anda dapat membukanya langsung atau menggunakan server statis lokal:

- Buka `index.html` langsung di browser, atau
- Jalankan server lokal (mis. Live Server di VS Code).

## Deployment ke GitHub Pages

1. Push repositori ini ke GitHub pada branch `main`.
2. Buka **Settings → Pages** di repositori GitHub Anda.
3. Pada bagian **Build and deployment**, pilih **Source: Deploy from a branch**.
4. Pilih branch `main` dan folder `/ (root)`, lalu klik **Save**.
5. Setelah beberapa saat, aplikasi akan tersedia di `https://<username>.github.io/<nama-repo>/`.

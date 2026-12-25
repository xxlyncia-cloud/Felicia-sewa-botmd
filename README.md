# Felicia-sewa-botmd
# WhatsApp Store Bot MD

Bot WhatsApp Store Multi-Device berbasis `@whiskeysockets/baileys` yang dirancang ringan dan siap dijalankan di panel Pterodactyl (Papaloid).

## Fitur Utama
- **Katalog Produk Otomatis:** Pelanggan cukup mengetik nama produk untuk melihat detail dan harga.
- **Tampilan Menu & List Estetik:** Format pesan rapi dan mudah dibaca.
- **Pembayaran QRIS:** Mengirim gambar QRIS langsung dalam bentuk buffer agar tidak gagal render.
- **Integrasi Link & Sosmed:** Menampilkan tautan Instagram, TikTok, WhatsApp Owner, Grup, dan Saluran WA.
- **Manajemen Produk (Owner):** Tambah dan hapus daftar produk langsung dari chat.
- **Kontrol Grup:** Buka dan tutup grup lewat perintah chat.
- **Status Transaksi:** Format balasan cepat untuk pesanan diproses (`proses`) dan selesai (`done`).
- **Fitur Sewa & JadiBot:** Mendukung info sewa bot dan pembuatan sesi *pairing code* untuk nomor penyewa.

## Struktur File
```text
├── index.js
├── database.json
├── package.json
└── README.md

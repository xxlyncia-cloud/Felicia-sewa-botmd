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

Percakapan dengan Gemini
Lengkapi script MD bot store yng kamu buat tadi

Berikut adalah kelanjutan dan versi lengkap dari script index.js beserta konfigurasi database.json dan package.json yang siap kamu pasang di panel Pterodactyl (Papaloid).

Versi ini sudah dilengkapi dengan semua fitur yang kamu minta sebelumnya:

Tampilan Katalog & List Cute (estetik dan rapi, tidak polos)

Sistem QRIS Otomatis & Aman (menggunakan fallback buffer/link langsung yang stabil agar gambar QRIS tidak rusak saat dikirim)

Integrasi Saluran WhatsApp (Channel), Grup, IG, TikTok, dan WA Owner

Fitur Sewa Bot (sewa) & jadibot (dasar multi-session agar penyewa bisa menautkan nomor bot mereka sendiri dengan pairing code)

Perbaikan Error sebelumnya (isGroup sudah terdefinisi dengan benar di awal handler, dan pengecekan owner di addlist sudah akurat menggunakan perbandingan nomor bersih).

1. package.json
Pastikan file ini sesuai agar semua dependency terinstal dengan benar di panel.

JSON
2. database.json
Simpan di folder utama (root). File ini menyimpan daftar produk (list), status toko, serta daftar penyewa.

JSON
Catatan: Pada qrisUrl, pastikan link yang digunakan adalah Direct Link (berakhiran .jpg atau .png, bukan halaman viewer [ibb.co.com/](https://ibb.co.com/)...). Jika link dari ImgBB tidak berakhiran ekstensi gambar, buka gambarnya di browser → klik kanan → Copy Image Address.

3. index.js
Salin seluruh kode di bawah ini ke dalam file index.js.

JavaScript
const {
    default: makeWASocket,
    useMultiFileAuthState,
    DisconnectReason,
    fetchLatestBaileysVersion,
    makeCacheableSignalKeyStore
} = require('@whiskeysockets/baileys');
const pino = require('pino');
const readline = require('readline');
const fs = require('fs');
const axios = require('axios');

// Pengaturan Dasar
const PREFIX = ''; // Kosong = tanpa prefix
const DB_PATH = './database.json';
const SESSION_DIR = './session_store';

// Membaca Database
function loadDB() {
    if (!fs.existsSync(DB_PATH)) {
        fs.writeFileSync(DB_PATH, JSON.stringify({ settings: {}, list: {}, sewa: [] }, null, 2));
    }
    return JSON.parse(fs.readFileSync(DB_PATH, 'utf-8'));
}

// Menyimpan Database
function saveDB(data) {
    fs.writeFileSync(DB_PATH, JSON.stringify(data, null, 2));
}

// Input Terminal untuk Pairing Code
const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
const question = (text) => new Promise((resolve) => rl.question(text, resolve));

// Menyimpan sesi aktif jadibot
const activeJadiBot = new Map();

async function startBot() {
    const { state, saveCreds } = await useMultiFileAuthState(SESSION_DIR);
    const { version } = await fetchLatestBaileysVersion();

    const sock = makeWASocket({
        version,
        logger: pino({ level: 'silent' }),
        printQRInTerminal: false,
        auth: {
            creds: state.creds,
            keys: makeCacheableSignalKeyStore(state.keys, pino({ level: 'silent' }))
        },
        browser: ['Ubuntu', 'Chrome', '20.0.04']
    });

    // Pairing Code Otomatis jika belum terdaftar
    if (!sock.authState.creds.registered) {
        const phoneNumber = await question('Masukkan nomor WhatsApp Bot (contoh: 6281234567890): ');
        const cleanNumber = phoneNumber.replace(/[^0-9]/g, '');
        setTimeout(async () => {
            const code = await sock.requestPairingCode(cleanNumber);
            console.log(`\n🔑 KODE PAIRING KAMU: ${code}\n`);
        }, 3000);
    }

    sock.ev.on('creds.update', saveCreds);

    sock.ev.on('connection.update', (update) => {
        const { connection, lastDisconnect } = update;
        if (connection === 'close') {
            const shouldReconnect = lastDisconnect?.error?.output?.statusCode !== DisconnectReason.loggedOut;
            console.log('Koneksi terputus. Reconnect:', shouldReconnect);
            if (shouldReconnect) startBot();
        } else if (connection === 'open') {
            console.log('✅ Bot Store berhasil terhubung!');
        }
    });

    // Handler Pesan Masuk
    sock.ev.on('messages.upsert', async ({ messages, type }) => {
        if (type !== 'notify') return;
        const msg = messages[0];
        if (!msg.message || msg.key.fromMe) return;

        const from = msg.key.remoteJid;
        const isGroup = from.endsWith('@g.us'); // Sudah terdefinisi aman
        const senderRaw = isGroup ? (msg.key.participant || msg.participant) : from;
        const senderNumber = senderRaw ? senderRaw.replace(/[^0-9]/g, '') : '';

        // Ambil teks pesan dari berbagai tipe pesan
        const body = (
            msg.message.conversation ||
            msg.message.extendedTextMessage?.text ||
            msg.message.imageMessage?.caption ||
            msg.message.videoMessage?.caption ||
            ''
        ).trim();

        if (!body) return;

        const db = loadDB();
        const ownerNumber = (db.settings.ownerNumber || '').replace(/[^0-9]/g, '');
        const isOwner = senderNumber === ownerNumber;

        // Parsing Command & Args
        const isCmd = PREFIX === '' ? true : body.startsWith(PREFIX);
        const args = isCmd ? body.slice(PREFIX.length).trim().split(/ +/) : [];
        const command = args.shift()?.toLowerCase() || '';
        const text = args.join(' ');

        const reply = (teks) => sock.sendMessage(from, { text: teks }, { quoted: msg });

        // ==========================================
        // 1. CEK OTOMATIS KEYWORD KATALOG (LIST)
        // ==========================================
        const lowerBody = body.toLowerCase();
        if (db.list[lowerBody]) {
            return reply(db.list[lowerBody]);
        }

        // ==========================================
        // 2. MENU UTAMA (CUTE STYLE)
        // ==========================================
        if (command === 'menu' || command === 'list') {
            const keys = Object.keys(db.list);
            const listItems = keys.length > 0
                ? keys.map((k) => `  ╰┈➤ ${k.toUpperCase()}`).join('\n')
                : '  ╰┈➤ _Belum ada produk_';

            const menuText = `╭─── • 🎀 *${db.settings.storeName || 'STORE BOT'}* 🎀 • ───╮
│  Hai! Silakan ketik nama produk
│  di bawah untuk melihat harga~
╰────────────────────────╯

🛍️ *KATALOG PRODUK*
${listItems}

⚙️ *PERINTAH STORE*
  ◦ \`pay\` / \`qris\` — Pembayaran
  ◦ \`done\` — Konfirmasi selesai (Owner)
  ◦ \`proses\` — Pesanan diproses (Owner)
  ◦ \`sosmed\` — Info & Saluran Owner
  ◦ \`sewa\` — Info Sewa Bot Store

👑 *MENU OWNER / ADMIN*
  ◦ \`addlist nama|isi\` — Tambah produk
  ◦ \`dellist nama\` — Hapus produk
  ◦ \`open\` / \`close\` — Buka/tutup grup
  ◦ \`jadibot 628xxx\` — Tautkan bot sewa`;

            return reply(menuText);
        }

        // ==========================================
        // 3. PEMBAYARAN & QRIS (STABIL)
        // ==========================================
        if (command === 'pay' || command === 'qris') {
            const qrisUrl = db.settings.qrisUrl;
            const caption = `╭─── • 💳 *PAYMENT QRIS* • ───╮
│ Silakan scan QRIS di atas
│ untuk melakukan pembayaran.
│
│ 📌 *Kirim bukti transfer*
│ setelah selesai membayar ya!
╰────────────────────────╯`;

            try {
                // Download sebagai buffer agar tidak gagal render di WhatsApp
                const res = await axios.get(qrisUrl, { responseType: 'arraybuffer', timeout: 10000 });
                await sock.sendMessage(from, {
                    image: Buffer.from(res.data, 'binary'),
                    caption
                }, { quoted: msg });
            } catch (err) {
                console.log('Gagal mengambil gambar QRIS:', err.message);
                await reply(`${caption}\n\n🔗 *Link QRIS:* ${qrisUrl}\n_(Pastikan URL di database.json adalah direct link gambar .jpg/.png)_`);
            }
            return;
        }

        // ==========================================
        // 4. SOSMED, GRUP & SALURAN WHATSAPP
        // ==========================================
        if (command === 'sosmed' || command === 'owner' || command === 'info') {
            const l = db.settings.links || {};
            const infoText = `╭─── • 🌸 *KONTAK & SOSMED* • ───╮
│ Jangan lupa mampir & follow ya!
╰────────────────────────╯

📸 *Instagram:* ${l.instagram || '-'}
🎵 *TikTok:* ${l.tiktok || '-'}
💬 *WhatsApp Owner:* ${l.whatsapp || '-'}
👥 *Grup Store:* ${l.group || '-'}
📢 *Saluran WA:* ${l.channel || '-'}`;
            return reply(infoText);
        }

        // ==========================================
        // 5. INFO SEWA BOT
        // ==========================================
        if (command === 'sewa') {
            const sewaText = `╭─── • 🤖 *OPEN SEWA BOT STORE* • ───╮
│ Mau punya bot store otomatis
│ di grup/tokomu sendiri?
│
│ • 1 Minggu: Rp 5.000
│ • 1 Bulan: Rp 15.000
│ • Permanen (JadiBot): Hubungi Owner
│
│ Minat? Ketik \`owner\` untuk order!
╰────────────────────────╯`;
            return reply(sewaText);
        }

        // ==========================================
        // 6. STATUS PESANAN (OWNER ONLY)
        // ==========================================
        if (command === 'proses') {
            if (!isOwner) return reply('⚠️ Fitur ini khusus Owner.');
            return reply(`「 *TRANSAKSI DIPROSES* 」\n\n📅 *Waktu:* ${new Date().toLocaleString('id-ID')}\n⏳ Mohon ditunggu, pesanan sedang kami proses~`);
        }

        if (command === 'done') {
            if (!isOwner) return reply('⚠️ Fitur ini khusus Owner.');
            return reply(`「 *TRANSAKSI SELESAI* 」\n\n📅 *Waktu:* ${new Date().toLocaleString('id-ID')}\n✅ Pesanan berhasil! Terima kasih sudah order di *${db.settings.storeName}* ✨`);
        }

        // ==========================================
        // 7. KELOLA LIST PRODUK (OWNER ONLY)
        // ==========================================
        if (command === 'addlist') {
            if (!isOwner) return reply('⚠️ Fitur ini khusus Owner.');
            if (!text.includes('|')) return reply('Format salah!\nContoh: `addlist spotify|Spotify 1 Bulan Rp 10.000`');

            const [key, ...valParts] = text.split('|');
            const cleanKey = key.trim().toLowerCase();
            const val = valParts.join('|').trim();

            if (!cleanKey || !val) return reply('Nama produk dan deskripsi tidak boleh kosong.');
            db.list[cleanKey] = val;
            saveDB(db);
            return reply(`✅ Berhasil menambahkan produk *${cleanKey.toUpperCase()}* ke katalog!`);
        }

        if (command === 'dellist') {
            if (!isOwner) return reply('⚠️ Fitur ini khusus Owner.');
            const cleanKey = text.trim().toLowerCase();
            if (!db.list[cleanKey]) return reply(`Produk *${cleanKey}* tidak ditemukan di katalog.`);

            delete db.list[cleanKey];
            saveDB(db);
            return reply(`🗑️ Produk *${cleanKey.toUpperCase()}* berhasil dihapus.`);
        }

        // ==========================================
        // 8. BUKA / TUTUP GRUP
        // ==========================================
        if (command === 'open' || command === 'close') {
            if (!isGroup) return reply('⚠️ Perintah ini hanya bisa dipakai di dalam grup.');
            if (!isOwner) return reply('⚠️ Fitur ini khusus Owner.');

            const setting = command === 'open' ? 'not_announcement' : 'announcement';
            await sock.groupSettingUpdate(from, setting);
            return reply(command === 'open' ? '🔓 Grup telah *DIBUKA*! Silakan berinteraksi.' : '🔒 Grup telah *DITUTUP* sementara.');
        }

        // ==========================================
        // 9. FITUR JADIBOT (OWNER ONLY)
        // ==========================================
        if (command === 'jadibot') {
            if (!isOwner) return reply('⚠️ Fitur ini khusus Owner.');
            const targetNum = text.replace(/[^0-9]/g, '');
            if (!targetNum || targetNum.length < 10) {
                return reply('Masukkan nomor target!\nContoh: `jadibot 6281234567890`');
            }
            if (activeJadiBot.has(targetNum)) {
                return reply('Nomor tersebut sudah aktif di sesi JadiBot.');
            }

            reply(`⏳ Menyiapkan sesi JadiBot untuk nomor *${targetNum}*...`);
            try {
                const subSessionDir = `./session_jadibot_${targetNum}`;
                const { state: subState, saveCreds: subSave } = await useMultiFileAuthState(subSessionDir);
                const subSock = makeWASocket({
                    version,
                    logger: pino({ level: 'silent' }),
                    printQRInTerminal: false,
                    auth: {
                        creds: subState.creds,
                        keys: makeCacheableSignalKeyStore(subState.keys, pino({ level: 'silent' }))
                    },
                    browser: ['Ubuntu', 'Chrome', '20.0.04']
                });

                activeJadiBot.set(targetNum, subSock);
                subSock.ev.on('creds.update', subSave);

                if (!subSock.authState.creds.registered) {
                    setTimeout(async () => {
                        const pairCode = await subSock.requestPairingCode(targetNum);
                        await reply(`🔑 *KODE PAIRING JADIBOT (${targetNum}):*\n\n\`${pairCode}\`\n\nMasukkan kode ini di perangkat tertaut WhatsApp penyewa.`);
                    }, 3000);
                }

                subSock.ev.on('connection.update', (upd) => {
                    if (upd.connection === 'open') {
                        reply(`✅ JadiBot untuk *${targetNum}* berhasil terhubung!`);
                    } else if (upd.connection === 'close') {
                        activeJadiBot.delete(targetNum);
                    }
                });
            } catch (err) {
                activeJadiBot.delete(targetNum);
                reply(`❌ Gagal memulai JadiBot: ${err.message}`);
            }
        }
    });
}

startBot();
Cara Pasang Cepat di Pterodactyl
Upload file package.json, database.json, dan index.js ke folder utama di menu Files panel Papaloid.

Pastikan kamu mengisi ownerNumber di database.json dengan format awalan 62 (tanpa + atau spasi) agar perintah addlist, dellist, dan jadibot mengenali nomormu.

Ganti qrisUrl dengan direct link gambar QRIS kamu (pastikan berakhiran .jpg/.png).

Klik tombol Start di tab Console, lalu masukkan nomor WhatsApp bot saat diminta untuk mendapatkan Pairing Code.

Itu udh termasuk sama fitur jadibot?

Ya, sudah termasuk—ada di Bagian 9 (jadibot) di bagian bawah script index.js tadi.

Tapi ada satu catatan penting soal versi dasar yang tadi:

Yang sudah ada: Perintah jadibot 628xxx akan membuat sesi baru, meminta pairing code ke nomor penyewa, dan menghubungkan WhatsApp mereka.

Yang belum ada (kalau ingin full fitur): Handler pesan (messages.upsert) di dalam sesi jadibot belum disambungkan ke fungsi perintah store (menu, list, pay, addlist, dll.). Jadi saat ini nomor penyewa hanya akan connect saja tanpa ikut membalas pesan pembeli.

Kalau kamu mau bot milik penyewa (jadibot) juga bisa membalas semua perintah store secara otomatis (termasuk punya menu, list, qris, dan bisa diatur terpisah oleh penyewa), tinggal rapikan fungsi messages.upsert ke dalam satu fungsi handleMessage(sock, msg, db) lalu panggil di bot utama dan di subSock (JadiBot).

Mau saya buatkan versi index.js yang sesi JadiBot-nya sudah langsung aktif membalas pesan store juga?

Buatkan readme.md nya dulu secara detail dan jelas

Saya akan membuatkan file README.md yang lengkap, terstruktur, dan mudah diikuti untuk panduan instalasi serta penggunaan script WhatsApp Store Bot MD di panel Pterodactyl.

Panduan Lengkap WA Store Bot MD
🎀 WhatsApp Store Bot MD (Pterodactyl Ready)
Script bot WhatsApp Store berbasis Multi-Device (Baileys) yang ringan, stabil, dan sudah dioptimalkan untuk dijalankan di panel Pterodactyl (seperti Papaloid) maupun VPS/Termux.

✨ Fitur Utama
Katalog & List Estetik: Tampilan menu dan daftar produk rapi, mudah dibaca oleh pembeli.

Auto-Responder Produk: Pembeli cukup mengetik nama produk (tanpa prefix) untuk melihat harga dan detail.

Sistem QRIS Stabil: Mengunduh gambar QRIS sebagai buffer sebelum dikirim agar gambar tidak rusak/gagal tampil di WhatsApp.

Info Sosmed & Saluran: Terintegrasi dengan link Instagram, TikTok, WhatsApp Owner, Grup Store, dan Saluran WhatsApp (Channel).

Manajemen Transaksi & Grup: Perintah khusus Owner/Admin untuk proses, done, open / close grup, addlist, dan dellist.

Pairing Code Login: Login mudah tanpa perlu scan QR di terminal—cukup masukkan nomor WhatsApp.

Fitur Sewa & JadiBot (Multi-Session): Mendukung pembuatan sesi bot tambahan (jadibot) menggunakan pairing code untuk penyewa.

📂 Struktur File
Pastikan semua file berikut berada di dalam satu folder utama (root):

├── package.json       # Daftar dependency/module Node.js
├── database.json      # Penyimpanan data toko, link sosmed, dan katalog produk
├── index.js           # Script utama bot
├── session_store/     # (Otomatis dibuat) Sesi login bot utama
└── README.md          # Dokumentasi panduan ini

⚙️ Persiapan & Konfigurasi (database.json)
Sebelum menjalankan bot, buka dan edit file database.json:

{
  "settings": {
    "storeName": "TOKO DIGITAL",
    "ownerNumber": "6281234567890",
    "qrisUrl": "https://i.ibb.co.com/tTKzz32m/qris.jpg",
    "links": {
      "instagram": "https://instagram.com/username",
      "tiktok": "https://tiktok.com/@username",
      "whatsapp": "https://wa.me/6281234567890",
      "group": "https://chat.whatsapp.com/xxxxxxxxxx",
      "channel": "https://whatsapp.com/channel/xxxxxxxxxx"
    }
  },
  "list": {
    "canva": "✨ *CANVA PRO INVITE*\n• 1 Bulan: Rp 5.000\n• 1 Tahun: Rp 15.000\n_Garansi penuh!_"
  },
  "sewa": []
}

⚠️ Catatan Penting:
ownerNumber: Gunakan awalan kode negara (628...) tanpa tanda +, spasi, atau tanda hubung -. Pastikan nomor ini adalah nomor pribadi Anda agar perintah khusus Owner (addlist, dellist, jadibot, dll.) bisa berfungsi.

qrisUrl: Wajib menggunakan Direct Link gambar (berakhiran .jpg atau .png). Jika menggunakan situs seperti ImgBB, buka gambar di browser → klik kanan → pilih Copy Image Address / Salin alamat gambar.

🚀 Cara Instalasi di Panel Pterodactyl
Login ke panel Pterodactyl (Papaloid) dan pilih server Anda.

Masuk ke menu Files, lalu upload ketiga file utama: package.json, database.json, dan index.js.
Masuk ke menu Startup, pastikan versi Node.js minimal Node.js 18 atau Node.js 20.
Masuk ke menu Console, lalu klik tombol Start.
Panel akan otomatis menginstal module dari package.json. Tunggu hingga muncul pertanyaan di console:
Masukkan nomor WhatsApp Bot (contoh: 6281234567890):
Ketik nomor WhatsApp yang akan dijadikan bot (format 628...), lalu tekan Enter.
Salin Kode Pairing yang muncul di console.
Di HP bot, buka WhatsApp → Perangkat Tertaut → Tautkan Perangkat → Tautkan dengan nomor telepon saja, lalu masukkan kode pairing tersebut.
Jika berhasil, console akan menampilkan: ✅ Bot Store berhasil terhubung!

📋 Daftar Perintah (Command)
Bot ini menggunakan mode tanpa prefix (bisa langsung ketik perintahnya).

🛍️ Perintah Pembeli / Umum
Perintah

Fungsi
menu / list
Menampilkan menu utama & daftar katalog produk
(nama produk)
Menampilkan detail & harga produk sesuai katalog
pay / qris
Menampilkan gambar QRIS pembayaran
sosmed / owner
Menampilkan link Instagram, TikTok, WA Owner, Grup & Saluran
sewa
Menampilkan informasi harga & cara sewa bot

👑 Perintah Khusus Owner / Admin
Perintah

Fungsi
addlist nama|isi
Menambahkan atau memperbarui produk di katalog
dellist nama
Menghapus produk dari katalog
proses
Mengirim pesan konfirmasi pesanan sedang diproses done
Mengirim pesan konfirmasi pesanan selesai open / close
Membuka atau menutup grup (khusus di dalam grup)
jadibot 628xxx
Membuat sesi bot baru & mengirim kode pairing ke nomor penyewa

Catatan Penting
Gunakan Direct Link untuk qrisUrl (berakhiran .jpg atau .png), bukan link halaman viewer.
Pastikan ownerNumber di database.json tidak menggunakan spasi, tanda -, atau + agar pengecekan akses owner berjalan akurat.
Jangan hapus folder session_store jika bot sudah terhubung, kecuali kamu ingin mengganti nomor bot atau login ulang.

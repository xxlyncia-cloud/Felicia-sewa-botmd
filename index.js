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

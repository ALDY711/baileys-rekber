'use strict'

/**
 * ╔══════════════════════════════════════════╗
 * ║   CONTOH BOT REKBER BAILEYS - SIAP PAKAI ║
 * ╚══════════════════════════════════════════╝
 * 
 * Cara pakai:
 *   node example/bot.js
 * 
 * Scan QR code yang muncul dengan WhatsApp.
 * Setelah connect, bot otomatis siap menerima command.
 */

const { createRekberBot } = require('../index')

;(async () => {
    // ── Konfigurasi Bot ────────────────────────────────────────────────────────
    const { sock, rekberBot, lidConverter, storage } = await createRekberBot({
        sessionDir:  './auth_info',      // Folder session WhatsApp
        dataDir:     './rekber-data',    // Folder data transaksi
        adminPhone:  '628123456789',     // Ganti dengan nomor admin/mediator
        prefix:      '!',               // Prefix command
        feePercent:  0,                 // Fee 0% (gratis)
        feeFixed:    0,                 // Fee tetap Rp 0
        debug:       false,             // Set true untuk debug LID
        // usePairingCode: true,         // Uncomment jika pakai pairing code
        // phoneNumber: '628xxx',        // Nomor WA untuk pairing code
    })

    // ── Event Handler Tambahan ─────────────────────────────────────────────────

    // Saat koneksi berubah
    sock.ev.on('connection.update', ({ connection, lastDisconnect, qr }) => {
        if (qr) {
            console.log('\n📱 Scan QR code di atas dengan WhatsApp\n')
        }
        if (connection === 'open') {
            console.log('🟢 Bot terkoneksi ke WhatsApp!')
            console.log(`🤖 Nomor bot: ${sock.user?.id}`)
        }
        if (connection === 'close') {
            const reason = lastDisconnect?.error?.output?.statusCode
            console.log('🔴 Koneksi terputus, alasan:', reason)
            // Restart otomatis kecuali logout (401)
            if (reason !== 401) {
                console.log('🔄 Reconnecting...')
                setTimeout(() => { require('./bot') }, 3000)
            }
        }
    })

    // ── Command Tambahan (Custom) ──────────────────────────────────────────────
    // Contoh: tambah command !ping, !status, dll

    sock.ev.on('messages.upsert', async ({ messages }) => {
        for (const msg of messages) {
            if (!msg.message || msg.key.fromMe) continue

            const text    = msg.message?.conversation
                         || msg.message?.extendedTextMessage?.text
                         || ''
            const sender  = sock.resolveSender(msg) || msg.key.remoteJid
            const chatJid = msg.key.remoteJid

            if (!text.startsWith('!')) continue

            const [cmd, ...args] = text.slice(1).trim().split(/\s+/)

            switch (cmd.toLowerCase()) {
                // ── !ping ──────────────────────────────────────────────────
                case 'ping':
                    await sock.sendMessage(chatJid, { text: '🏓 Pong! Bot rekber aktif.' })
                    break

                // ── !status bot ───────────────────────────────────────────
                case 'status': {
                    const stats     = storage.getStats()
                    const lidStats  = lidConverter.getStats()
                    const allTx     = rekberBot.rekber.getAll()
                    const activeTx  = allTx.filter(t => !['DONE','CANCELLED','REFUNDED'].includes(t.status))

                    await sock.sendMessage(chatJid, { text:
                        `📊 *Status Bot Rekber*\n\n` +
                        `🤖 Nomor: ${sock.user?.id?.split(':')[0]}\n` +
                        `💾 Total TX  : ${stats.totalTransactions}\n` +
                        `⚡ TX Aktif  : ${activeTx.length}\n` +
                        `🔗 LID Cache : ${lidStats.lidMappings} entri\n` +
                        `📁 Data Dir  : ${stats.dataDir}`
                    })
                    break
                }

                // ── !resolveall <input> ───────────────────────────────────
                case 'resolveall': {
                    const input  = args[0]
                    if (!input) break
                    const result = lidConverter.resolveAll(input)
                    await sock.sendMessage(chatJid, { text:
                        `🔍 Resolve: ${input}\n` +
                        `JID  : ${result?.jid   || '-'}\n` +
                        `LID  : ${result?.lid   || '-'}\n` +
                        `Phone: ${result?.phone || '-'}\n` +
                        `Nama : ${result?.name  || '-'}`
                    })
                    break
                }

                // ── !backup ───────────────────────────────────────────────
                case 'backup': {
                    // Hanya admin
                    const adminJid = rekberBot.rekber.options.adminJid
                    if (adminJid && sender !== adminJid) break
                    const ok = storage.backup()
                    await sock.sendMessage(chatJid, {
                        text: ok ? '✅ Backup berhasil!' : '❌ Backup gagal!'
                    })
                    break
                }

                // ── !cleanup ──────────────────────────────────────────────
                case 'cleanup': {
                    const adminJid = rekberBot.rekber.options.adminJid
                    if (adminJid && sender !== adminJid) break
                    const removed = storage.cleanup(30)
                    await sock.sendMessage(chatJid, {
                        text: `🧹 Cleanup selesai. Hapus ${removed} transaksi lama.`
                    })
                    break
                }
            }
        }
    })

    // ── Cleanup periodik setiap hari ──────────────────────────────────────────
    setInterval(() => {
        storage.cleanup(30)
        console.log('[Scheduler] Auto cleanup selesai')
    }, 24 * 60 * 60 * 1000)

})()

'use strict'

const { RekberManager, RekberStatus } = require('./RekberManager')
const { LidConverter } = require('../lid/LidConverter')

/**
 * RekberBot
 * Handler command rekber yang langsung terintegrasi dengan Baileys
 * Daftarkan satu kali, semua command rekber langsung jalan
 */
class RekberBot {
    /**
     * @param {object} sock       - Baileys socket (sudah di-patch)
     * @param {object} options
     * @param {string} options.prefix     - Prefix command (default: '!')
     * @param {string} options.adminPhone - Nomor admin/mediator
     * @param {number} options.feePercent - Fee rekber dalam %
     * @param {number} options.feeFixed   - Fee tetap
     */
    constructor(sock, options = {}) {
        this.sock = sock
        this.converter = sock.lidConverter || new LidConverter()
        this.prefix = options.prefix || '!'

        const adminJid = options.adminPhone
            ? LidConverter.normalizePhone(options.adminPhone) + '@s.whatsapp.net'
            : null

        this.rekber = new RekberManager(this.converter, {
            feePercent: options.feePercent || 0,
            feeFixed:   options.feeFixed || 0,
            adminJid,
        })

        this._setupEvents()
    }

    _setupEvents() {
        this.rekber.on('created',   (tx) => this._notifyCreated(tx))
        this.rekber.on('agreed',    (tx) => this._notifyAgreed(tx))
        this.rekber.on('paid',      (tx) => this._notifyPaid(tx))
        this.rekber.on('confirmed', (tx) => this._notifyConfirmed(tx))
        this.rekber.on('completed', (tx) => this._notifyDone(tx))
        this.rekber.on('disputed',  (tx) => this._notifyDisputed(tx))
        this.rekber.on('cancelled', (tx) => this._notifyCancelled(tx))
        this.rekber.on('refunded',  (tx) => this._notifyRefunded(tx))
    }

    /**
     * Proses pesan masuk - daftarkan ke messages.upsert event
     * @param {{ messages: any[] }} param
     */
    async handleMessages({ messages }) {
        for (const msg of messages) {
            try {
                await this._processMessage(msg)
            } catch (e) {
                console.error('[RekberBot] Error:', e.message)
            }
        }
    }

    async _processMessage(msg) {
        if (!msg.message) return
        if (msg.key.fromMe) return

        const sender   = this.sock.resolveSender ? this.sock.resolveSender(msg) : msg.key.participant || msg.key.remoteJid
        const chatJid  = msg.key.remoteJid
        const isGroup  = LidConverter.isGroup(chatJid)
        const replyTo  = isGroup ? chatJid : sender

        const textMsg  = msg.message?.conversation
            || msg.message?.extendedTextMessage?.text
            || msg.message?.imageMessage?.caption
            || ''

        if (!textMsg.startsWith(this.prefix)) return

        const [cmd, ...args] = textMsg.slice(this.prefix.length).trim().split(/\s+/)
        const command = cmd.toLowerCase()

        // ── COMMANDS ──────────────────────────────────────────────────────
        switch (command) {
            case 'rekber':
            case 'rb':
                await this._cmdCreate(msg, sender, replyTo, args, chatJid)
                break
            case 'setuju':
            case 'agree':
                await this._cmdAgree(msg, sender, replyTo, args)
                break
            case 'bayar':
            case 'pay':
                await this._cmdPay(msg, sender, replyTo, args)
                break
            case 'terima':
            case 'received':
                await this._cmdReceived(msg, sender, replyTo, args)
                break
            case 'selesai':
            case 'done':
                await this._cmdDone(msg, sender, replyTo, args)
                break
            case 'sengketa':
            case 'dispute':
                await this._cmdDispute(msg, sender, replyTo, args)
                break
            case 'batal':
            case 'cancel':
                await this._cmdCancel(msg, sender, replyTo, args)
                break
            case 'cektx':
            case 'checktx':
            case 'info':
                await this._cmdInfo(msg, sender, replyTo, args)
                break
            case 'listtx':
            case 'txsaya':
                await this._cmdListTx(msg, sender, replyTo)
                break
            case 'resolvelid':
            case 'ceklid':
                await this._cmdResolveLid(msg, sender, replyTo, args)
                break
            case 'help':
            case 'rekberhelp':
                await this._cmdHelp(replyTo)
                break
        }
    }

    // ── COMMAND HANDLERS ─────────────────────────────────────────────────────

    /**
     * !rekber @seller 500000 Beli akun ML
     * !rekber 628xxx 500000 Beli akun ML
     * !rekber lid:12345 500000 Beli akun ML
     */
    async _cmdCreate(msg, sender, replyTo, args, chatJid) {
        // Parse mention atau arg pertama sebagai seller
        const mentionedJids = msg.message?.extendedTextMessage?.contextInfo?.mentionedJid || []
        
        let sellerInput = args[0]
        let amountStr   = args[1]
        let desc        = args.slice(2).join(' ')

        // Jika ada mention, gunakan itu sebagai seller
        if (mentionedJids.length > 0) {
            sellerInput = mentionedJids[0]
            // Kalau ada mention, args bergeser: !rekber @seller 500000 desc
            amountStr = args[1]
            desc = args.slice(2).join(' ')
        }

        if (!sellerInput || !amountStr) {
            return this._reply(replyTo, `❌ Format salah!\nContoh:\n${this.prefix}rekber @seller 500000 Beli item\n${this.prefix}rekber 628xxx 500000 Beli item\n${this.prefix}rekber lid:12345 500000 Beli item`)
        }

        const amount = parseFloat(amountStr.replace(/[^0-9.]/g, ''))
        if (isNaN(amount) || amount <= 0) {
            return this._reply(replyTo, '❌ Nominal tidak valid')
        }

        try {
            const tx = this.rekber.create({
                buyer:    sender,
                seller:   sellerInput,
                amount,
                desc:     desc || 'Transaksi Rekber',
                groupJid: LidConverter.isGroup(chatJid) ? chatJid : null,
                createdBy: sender,
            })
            // Notifikasi sudah dikirim via event 'created'
        } catch (e) {
            await this._reply(replyTo, `❌ Gagal buat rekber: ${e.message}`)
        }
    }

    async _cmdAgree(msg, sender, replyTo, args) {
        const txId = args[0]?.toUpperCase()
        if (!txId) return this._reply(replyTo, `❌ Masukkan ID transaksi\nContoh: ${this.prefix}setuju RKB-XXXXX-0001`)
        try {
            this.rekber.agree(txId, sender)
        } catch (e) {
            await this._reply(replyTo, `❌ ${e.message}`)
        }
    }

    async _cmdPay(msg, sender, replyTo, args) {
        const txId  = args[0]?.toUpperCase()
        const proof = args.slice(1).join(' ') || null
        if (!txId) return this._reply(replyTo, `❌ Format: ${this.prefix}bayar RKB-XXXXX bukti_transfer`)
        try {
            this.rekber.confirmPayment(txId, sender, proof)
        } catch (e) {
            await this._reply(replyTo, `❌ ${e.message}`)
        }
    }

    async _cmdReceived(msg, sender, replyTo, args) {
        const txId = args[0]?.toUpperCase()
        if (!txId) return this._reply(replyTo, `❌ Format: ${this.prefix}terima RKB-XXXXX`)
        try {
            this.rekber.confirmReceived(txId, sender)
        } catch (e) {
            await this._reply(replyTo, `❌ ${e.message}`)
        }
    }

    async _cmdDone(msg, sender, replyTo, args) {
        const txId = args[0]?.toUpperCase()
        if (!txId) return this._reply(replyTo, `❌ Format: ${this.prefix}selesai RKB-XXXXX`)
        try {
            this.rekber.complete(txId, sender)
        } catch (e) {
            await this._reply(replyTo, `❌ ${e.message}`)
        }
    }

    async _cmdDispute(msg, sender, replyTo, args) {
        const txId   = args[0]?.toUpperCase()
        const reason = args.slice(1).join(' ')
        if (!txId) return this._reply(replyTo, `❌ Format: ${this.prefix}sengketa RKB-XXXXX alasan`)
        try {
            this.rekber.dispute(txId, sender, reason)
        } catch (e) {
            await this._reply(replyTo, `❌ ${e.message}`)
        }
    }

    async _cmdCancel(msg, sender, replyTo, args) {
        const txId   = args[0]?.toUpperCase()
        const reason = args.slice(1).join(' ')
        if (!txId) return this._reply(replyTo, `❌ Format: ${this.prefix}batal RKB-XXXXX alasan`)
        try {
            this.rekber.cancel(txId, sender, reason)
        } catch (e) {
            await this._reply(replyTo, `❌ ${e.message}`)
        }
    }

    async _cmdInfo(msg, sender, replyTo, args) {
        const txId = args[0]?.toUpperCase()
        if (!txId) return this._reply(replyTo, `❌ Format: ${this.prefix}cektx RKB-XXXXX`)
        const text = this.rekber.formatTx(txId)
        await this._reply(replyTo, text)
    }

    async _cmdListTx(msg, sender, replyTo) {
        const txList = this.rekber.getActiveByUser(sender)
        if (txList.length === 0) return this._reply(replyTo, '📭 Tidak ada transaksi aktif')
        
        let text = `📋 *Transaksi Aktif Anda* (${txList.length})\n\n`
        for (const tx of txList) {
            const role = tx.buyer === sender ? '👤 Buyer' : '🏪 Seller'
            const fmt = (n) => new Intl.NumberFormat('id-ID').format(n)
            text += `• \`${tx.id}\` - ${role}\n  ${tx.desc} | Rp ${fmt(tx.amount)} | ${tx.status}\n\n`
        }
        await this._reply(replyTo, text)
    }

    async _cmdResolveLid(msg, sender, replyTo, args) {
        const input = args[0]
        if (!input) return this._reply(replyTo, `❌ Format: ${this.prefix}ceklid <lid/jid/nomor>`)
        
        const result = this.converter.resolveAll(input)
        if (!result) return this._reply(replyTo, '❌ Tidak bisa resolve')
        
        let text = `🔍 *Resolve LID/JID*\n`
        text += `Input : \`${input}\`\n`
        text += `JID   : ${result.jid || '❓ Tidak diketahui'}\n`
        text += `LID   : ${result.lid || '❓ Tidak ada di cache'}\n`
        text += `Phone : ${result.phone || '❓ Tidak diketahui'}\n`
        text += `Nama  : ${result.name || '❓'}\n`
        text += `Status: ${result.isResolved ? '✅ Berhasil' : '⚠️ Parsial'}`
        
        await this._reply(replyTo, text)
    }

    async _cmdHelp(replyTo) {
        const p = this.prefix
        const text = `🏦 *BANTUAN BOT REKBER*\n\n` +
            `*Buat Rekber:*\n\`${p}rekber @seller/nomor/LID [nominal] [deskripsi]\`\n\n` +
            `*Manajemen Transaksi:*\n` +
            `\`${p}setuju [ID]\` - Setujui transaksi\n` +
            `\`${p}bayar [ID] [bukti]\` - Konfirmasi pembayaran\n` +
            `\`${p}terima [ID]\` - Konfirmasi terima barang\n` +
            `\`${p}selesai [ID]\` - Selesaikan transaksi\n\n` +
            `*Lainnya:*\n` +
            `\`${p}sengketa [ID] [alasan]\` - Buka sengketa\n` +
            `\`${p}batal [ID] [alasan]\` - Batalkan\n` +
            `\`${p}cektx [ID]\` - Cek info transaksi\n` +
            `\`${p}txsaya\` - Daftar transaksi aktif\n` +
            `\`${p}ceklid [LID/JID/nomor]\` - Resolve LID\n`
        await this._reply(replyTo, text)
    }

    // ── NOTIFIKASI EVENT ─────────────────────────────────────────────────────

    async _notifyCreated(tx) {
        const dest = tx.groupJid || tx.buyer
        const fmt = (n) => new Intl.NumberFormat('id-ID').format(n)
        const fmtJid = (j) => j ? j.split('@')[0] : '-'

        let text = `🏦 *REKBER DIBUAT*\n\n`
        text += `ID: \`${tx.id}\`\n`
        text += `👤 Buyer  : @${fmtJid(tx.buyer)}\n`
        text += `🏪 Seller : @${fmtJid(tx.seller)}\n`
        text += `📦 Item   : ${tx.desc}\n`
        text += `💰 Nominal: Rp ${fmt(tx.amount)}`
        if (tx.fee > 0) text += `\n💳 Fee: Rp ${fmt(tx.fee)} | Total: Rp ${fmt(tx.totalAmount)}`
        text += `\n\n✅ Ketik \`${this.prefix}setuju ${tx.id}\` untuk menyetujui`

        await this._reply(dest, text, [tx.buyer, tx.seller])
    }

    async _notifyAgreed(tx) {
        const dest = tx.groupJid || tx.buyer
        const status = tx.buyerAgreed && tx.sellerAgreed
            ? `✅ Kedua pihak setuju! Buyer silahkan transfer & ketik \`${this.prefix}bayar ${tx.id} [bukti]\``
            : `⏳ Menunggu konfirmasi pihak lain...`
        await this._reply(dest, `🤝 *Setuju Rekber* \`${tx.id}\`\n${status}`, [tx.buyer, tx.seller])
    }

    async _notifyPaid(tx) {
        const dest = tx.groupJid || tx.seller
        const fmt = (n) => new Intl.NumberFormat('id-ID').format(n)
        let text = `💸 *PEMBAYARAN MASUK* \`${tx.id}\`\n`
        text += `Nominal: Rp ${fmt(tx.amount)}\n`
        if (tx.paymentProof) text += `Bukti: ${tx.paymentProof}\n`
        text += `\nSeller: kirim barang/akun ke buyer\nBuyer: ketik \`${this.prefix}terima ${tx.id}\` jika sudah terima`
        await this._reply(dest, text, [tx.buyer, tx.seller])
    }

    async _notifyConfirmed(tx) {
        const dest = tx.groupJid || tx.buyer
        await this._reply(dest, `✅ *Barang Diterima* \`${tx.id}\`\nDana akan segera dilepas ke seller\nKetik \`${this.prefix}selesai ${tx.id}\` untuk finalisasi`, [tx.buyer, tx.seller])
    }

    async _notifyDone(tx) {
        const dest = tx.groupJid || tx.seller
        const fmt = (n) => new Intl.NumberFormat('id-ID').format(n)
        await this._reply(dest, `🎉 *REKBER SELESAI* \`${tx.id}\`\nDana Rp ${fmt(tx.amount)} dilepas ke seller\nTerima kasih telah menggunakan rekber!`, [tx.buyer, tx.seller])
    }

    async _notifyDisputed(tx) {
        const dest = tx.groupJid || (this.rekber.options.adminJid || tx.buyer)
        await this._reply(dest, `⚠️ *SENGKETA DIBUKA* \`${tx.id}\`\nAdmin akan segera menghubungi kedua pihak`, [tx.buyer, tx.seller])
    }

    async _notifyCancelled(tx) {
        const dest = tx.groupJid || tx.buyer
        await this._reply(dest, `❌ *REKBER DIBATALKAN* \`${tx.id}\``, [tx.buyer, tx.seller])
    }

    async _notifyRefunded(tx) {
        const dest = tx.groupJid || tx.buyer
        const fmt = (n) => new Intl.NumberFormat('id-ID').format(n)
        await this._reply(dest, `↩️ *REFUND* \`${tx.id}\`\nDana Rp ${fmt(tx.amount)} dikembalikan ke buyer`, [tx.buyer, tx.seller])
    }

    // ── HELPERS ───────────────────────────────────────────────────────────────

    async _reply(jid, text, mentions = []) {
        try {
            await this.sock.sendMessage(jid, { text, mentions })
        } catch (e) {
            console.error('[RekberBot] Gagal kirim pesan:', e.message)
        }
    }
}

module.exports = { RekberBot }

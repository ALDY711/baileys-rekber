'use strict'

const { LidConverter } = require('../lid/LidConverter')
const { EventEmitter } = require('events')

/**
 * STATUS TRANSAKSI REKBER
 */
const RekberStatus = {
    PENDING:   'PENDING',    // Baru dibuat, menunggu konfirmasi
    AGREED:    'AGREED',     // Kedua pihak setuju
    PAID:      'PAID',       // Pembeli sudah transfer
    CONFIRMED: 'CONFIRMED',  // Penjual konfirmasi terima dana
    DONE:      'DONE',       // Selesai, dana dilepas ke penjual
    DISPUTED:  'DISPUTED',   // Dalam sengketa
    CANCELLED: 'CANCELLED',  // Dibatalkan
    REFUNDED:  'REFUNDED',   // Dana dikembalikan ke pembeli
}

/**
 * RekberManager
 * Sistem rekening bersama (escrow) untuk bot WhatsApp
 * Mendukung LID, JID, dan nomor telepon
 */
class RekberManager extends EventEmitter {
    /**
     * @param {LidConverter} lidConverter
     * @param {object} options
     */
    constructor(lidConverter, options = {}) {
        super()
        this.converter = lidConverter || new LidConverter()
        this.transactions = new Map()  // txId → Transaction
        this.userTx = new Map()        // jid → Set<txId>
        this.options = {
            currency: options.currency || 'IDR',
            feePercent: options.feePercent || 0,   // % fee rekber (0 = gratis)
            feeFixed: options.feeFixed || 0,        // fee tetap
            adminJid: options.adminJid || null,     // JID admin/mediator
            autoExpireMs: options.autoExpireMs || 24 * 60 * 60 * 1000, // 24 jam
        }
        this._txCounter = 0
    }

    // ─── UTILS ───────────────────────────────────────────────────────────────

    _resolveJid(input) {
        return this.converter.resolveToJid(input) || LidConverter.normalize(input)
    }

    _generateTxId() {
        this._txCounter++
        const ts = Date.now().toString(36).toUpperCase()
        const seq = String(this._txCounter).padStart(4, '0')
        return `RKB-${ts}-${seq}`
    }

    _addUserTx(jid, txId) {
        if (!this.userTx.has(jid)) this.userTx.set(jid, new Set())
        this.userTx.get(jid).add(txId)
    }

    _calcFee(amount) {
        const pct = (amount * this.options.feePercent) / 100
        return Math.ceil(pct + this.options.feeFixed)
    }

    // ─── BUAT TRANSAKSI ──────────────────────────────────────────────────────

    /**
     * Buat transaksi rekber baru
     * @param {object} params
     * @param {string} params.buyer   - JID/LID/nomor pembeli
     * @param {string} params.seller  - JID/LID/nomor penjual
     * @param {number} params.amount  - Nominal transaksi
     * @param {string} params.desc    - Deskripsi barang/jasa
     * @param {string} [params.groupJid] - JID grup (jika dibuat dari grup)
     * @param {string} [params.createdBy] - JID pembuat
     */
    create({ buyer, seller, amount, desc, groupJid, createdBy }) {
        const buyerJid  = this._resolveJid(buyer)
        const sellerJid = this._resolveJid(seller)

        if (!buyerJid)  throw new Error(`Tidak bisa resolve JID pembeli: ${buyer}`)
        if (!sellerJid) throw new Error(`Tidak bisa resolve JID penjual: ${seller}`)
        if (buyerJid === sellerJid) throw new Error('Pembeli dan penjual tidak boleh sama')
        if (!amount || amount <= 0) throw new Error('Nominal harus lebih dari 0')

        const txId = this._generateTxId()
        const fee  = this._calcFee(amount)
        const now  = Date.now()

        const tx = {
            id:           txId,
            buyer:        buyerJid,
            seller:       sellerJid,
            amount:       amount,
            fee:          fee,
            totalAmount:  amount + fee,
            desc:         desc || '-',
            status:       RekberStatus.PENDING,
            groupJid:     groupJid || null,
            createdBy:    this._resolveJid(createdBy) || buyerJid,
            createdAt:    now,
            updatedAt:    now,
            expireAt:     now + this.options.autoExpireMs,
            history:      [{ status: RekberStatus.PENDING, at: now, by: buyerJid }],
            buyerAgreed:  false,
            sellerAgreed: false,
            paymentProof: null,
            notes:        [],
        }

        this.transactions.set(txId, tx)
        this._addUserTx(buyerJid, txId)
        this._addUserTx(sellerJid, txId)

        this.emit('created', tx)
        return tx
    }

    // ─── AKSI TRANSAKSI ──────────────────────────────────────────────────────

    /**
     * Setujui transaksi (buyer/seller agree)
     */
    agree(txId, byUser) {
        const tx = this._getTx(txId)
        const jid = this._resolveJid(byUser)

        if (jid === tx.buyer) tx.buyerAgreed = true
        else if (jid === tx.seller) tx.sellerAgreed = true
        else throw new Error('Hanya buyer/seller yang bisa menyetujui')

        if (tx.buyerAgreed && tx.sellerAgreed) {
            this._setStatus(tx, RekberStatus.AGREED, jid)
        } else {
            tx.updatedAt = Date.now()
        }

        this.emit('agreed', tx, jid)
        return tx
    }

    /**
     * Konfirmasi pembayaran (buyer sudah transfer)
     * @param {string} txId
     * @param {string} byUser - JID buyer
     * @param {string} [proof] - Link bukti transfer / nomor referensi
     */
    confirmPayment(txId, byUser, proof = null) {
        const tx = this._getTx(txId)
        const jid = this._resolveJid(byUser)

        if (jid !== tx.buyer) throw new Error('Hanya buyer yang bisa konfirmasi pembayaran')
        if (![RekberStatus.AGREED, RekberStatus.PENDING].includes(tx.status)) {
            throw new Error(`Status transaksi harus AGREED/PENDING, bukan ${tx.status}`)
        }

        tx.paymentProof = proof
        this._setStatus(tx, RekberStatus.PAID, jid)
        this.emit('paid', tx, proof)
        return tx
    }

    /**
     * Konfirmasi barang diterima & minta dana dilepas (buyer)
     */
    confirmReceived(txId, byUser) {
        const tx = this._getTx(txId)
        const jid = this._resolveJid(byUser)

        if (jid !== tx.buyer) throw new Error('Hanya buyer yang bisa konfirmasi terima barang')
        if (tx.status !== RekberStatus.PAID) throw new Error('Status harus PAID')

        this._setStatus(tx, RekberStatus.CONFIRMED, jid)
        this.emit('confirmed', tx)
        return tx
    }

    /**
     * Selesaikan transaksi - dana dilepas ke seller
     * Bisa dilakukan: buyer/admin setelah CONFIRMED
     */
    complete(txId, byUser) {
        const tx = this._getTx(txId)
        const jid = this._resolveJid(byUser)

        const isAdmin  = this.options.adminJid && jid === this._resolveJid(this.options.adminJid)
        const isBuyer  = jid === tx.buyer
        const isSeller = jid === tx.seller

        if (!isBuyer && !isSeller && !isAdmin) {
            throw new Error('Tidak punya izin untuk menyelesaikan transaksi ini')
        }
        if (![RekberStatus.CONFIRMED, RekberStatus.PAID].includes(tx.status)) {
            throw new Error(`Tidak bisa complete dari status ${tx.status}`)
        }

        this._setStatus(tx, RekberStatus.DONE, jid)
        this.emit('completed', tx)
        return tx
    }

    /**
     * Buka sengketa
     */
    dispute(txId, byUser, reason = '') {
        const tx = this._getTx(txId)
        const jid = this._resolveJid(byUser)

        if (jid !== tx.buyer && jid !== tx.seller) {
            throw new Error('Hanya buyer/seller yang bisa membuka sengketa')
        }
        if ([RekberStatus.DONE, RekberStatus.CANCELLED, RekberStatus.REFUNDED].includes(tx.status)) {
            throw new Error('Transaksi sudah selesai, tidak bisa dispute')
        }

        tx.notes.push({ by: jid, text: reason, at: Date.now() })
        this._setStatus(tx, RekberStatus.DISPUTED, jid)
        this.emit('disputed', tx, reason)
        return tx
    }

    /**
     * Batalkan transaksi
     */
    cancel(txId, byUser, reason = '') {
        const tx = this._getTx(txId)
        const jid = this._resolveJid(byUser)

        const isAdmin  = this.options.adminJid && jid === this._resolveJid(this.options.adminJid)
        const isParty  = jid === tx.buyer || jid === tx.seller

        if (!isParty && !isAdmin) throw new Error('Tidak punya izin untuk membatalkan')
        if ([RekberStatus.DONE, RekberStatus.CANCELLED].includes(tx.status)) {
            throw new Error('Transaksi sudah selesai')
        }

        tx.notes.push({ by: jid, text: reason, at: Date.now() })
        this._setStatus(tx, RekberStatus.CANCELLED, jid)
        this.emit('cancelled', tx)
        return tx
    }

    /**
     * Refund ke buyer (admin/mediator)
     */
    refund(txId, byAdmin, reason = '') {
        const tx = this._getTx(txId)
        const jid = this._resolveJid(byAdmin)

        const isAdmin = this.options.adminJid && jid === this._resolveJid(this.options.adminJid)
        if (!isAdmin) throw new Error('Hanya admin/mediator yang bisa refund')

        tx.notes.push({ by: jid, text: reason, at: Date.now() })
        this._setStatus(tx, RekberStatus.REFUNDED, jid)
        this.emit('refunded', tx)
        return tx
    }

    // ─── QUERY ───────────────────────────────────────────────────────────────

    get(txId) {
        return this.transactions.get(txId) || null
    }

    getByUser(userInput) {
        const jid = this._resolveJid(userInput)
        if (!jid) return []
        const txIds = this.userTx.get(jid) || new Set()
        return [...txIds].map(id => this.transactions.get(id)).filter(Boolean)
    }

    getActiveByUser(userInput) {
        return this.getByUser(userInput).filter(tx =>
            ![RekberStatus.DONE, RekberStatus.CANCELLED, RekberStatus.REFUNDED].includes(tx.status)
        )
    }

    getAll() {
        return [...this.transactions.values()]
    }

    getByStatus(status) {
        return this.getAll().filter(tx => tx.status === status)
    }

    // ─── FORMAT OUTPUT ───────────────────────────────────────────────────────

    /**
     * Format info transaksi untuk dikirim ke WhatsApp
     */
    formatTx(txId) {
        const tx = this.get(txId)
        if (!tx) return `❌ Transaksi ${txId} tidak ditemukan`

        const statusEmoji = {
            [RekberStatus.PENDING]:   '⏳',
            [RekberStatus.AGREED]:    '🤝',
            [RekberStatus.PAID]:      '💸',
            [RekberStatus.CONFIRMED]: '✅',
            [RekberStatus.DONE]:      '🎉',
            [RekberStatus.DISPUTED]:  '⚠️',
            [RekberStatus.CANCELLED]: '❌',
            [RekberStatus.REFUNDED]:  '↩️',
        }

        const fmt = (n) => new Intl.NumberFormat('id-ID').format(n)
        const fmtJid = (j) => j ? j.split('@')[0] : '-'
        const fmtDate = (ts) => new Date(ts).toLocaleString('id-ID', { timeZone: 'Asia/Jakarta' })

        let text = `╔══ 🏦 *REKBER* ══╗\n`
        text += `║ ID: \`${tx.id}\`\n`
        text += `║ Status: ${statusEmoji[tx.status]} *${tx.status}*\n`
        text += `╠═══════════════╣\n`
        text += `║ 👤 Buyer  : @${fmtJid(tx.buyer)}\n`
        text += `║ 👤 Seller : @${fmtJid(tx.seller)}\n`
        text += `╠═══════════════╣\n`
        text += `║ 📦 Item   : ${tx.desc}\n`
        text += `║ 💰 Nominal: Rp ${fmt(tx.amount)}\n`
        if (tx.fee > 0) {
            text += `║ 💳 Fee    : Rp ${fmt(tx.fee)}\n`
            text += `║ 💵 Total  : Rp ${fmt(tx.totalAmount)}\n`
        }
        text += `╠═══════════════╣\n`
        text += `║ 🤝 Buyer setuju : ${tx.buyerAgreed ? '✅' : '❌'}\n`
        text += `║ 🤝 Seller setuju: ${tx.sellerAgreed ? '✅' : '❌'}\n`
        if (tx.paymentProof) {
            text += `║ 🧾 Bukti: ${tx.paymentProof}\n`
        }
        text += `╠═══════════════╣\n`
        text += `║ 📅 Dibuat : ${fmtDate(tx.createdAt)}\n`
        text += `║ ⏰ Expired: ${fmtDate(tx.expireAt)}\n`
        text += `╚══════════════════╝`
        return text
    }

    // ─── INTERNAL ────────────────────────────────────────────────────────────

    _getTx(txId) {
        const tx = this.transactions.get(txId)
        if (!tx) throw new Error(`Transaksi ${txId} tidak ditemukan`)
        return tx
    }

    _setStatus(tx, status, by) {
        tx.status = status
        tx.updatedAt = Date.now()
        tx.history.push({ status, at: tx.updatedAt, by })
    }
}

module.exports = { RekberManager, RekberStatus }

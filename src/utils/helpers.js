'use strict'

const { LidConverter } = require('../lid/LidConverter')

/**
 * Format Rupiah
 */
function formatRupiah(amount) {
    return 'Rp ' + new Intl.NumberFormat('id-ID').format(amount)
}

/**
 * Format tanggal ke WIB
 */
function formatDate(ts) {
    return new Date(ts).toLocaleString('id-ID', {
        timeZone: 'Asia/Jakarta',
        day: '2-digit', month: 'short', year: 'numeric',
        hour: '2-digit', minute: '2-digit'
    })
}

/**
 * Format JID ke format tampilan (@628xxx)
 */
function formatJid(jid) {
    if (!jid) return '-'
    return '@' + LidConverter.extractNumber(jid)
}

/**
 * Sleep helper
 */
function sleep(ms) {
    return new Promise(r => setTimeout(r, ms))
}

/**
 * Parse nomor dari teks (untuk extract mention atau nomor manual)
 * Contoh: "628123456789" / "@628123456789" / "+62 812-3456-789"
 */
function parsePhoneFromText(text) {
    if (!text) return null
    const cleaned = text.replace(/[\s\-\+\(\)@]/g, '')
    if (/^\d{8,15}$/.test(cleaned)) {
        return LidConverter.normalizePhone(cleaned)
    }
    return null
}

/**
 * Extract semua nomor dari teks pesan
 */
function extractPhonesFromText(text) {
    if (!text) return []
    const matches = text.match(/(?:\+?62|0)?[8][0-9]{7,11}/g) || []
    return matches.map(m => LidConverter.normalizePhone(m.replace(/\D/g, '')))
}

/**
 * Cek apakah pesan adalah balasan (quoted)
 */
function isQuotedMessage(msg) {
    return !!msg?.message?.extendedTextMessage?.contextInfo?.quotedMessage
}

/**
 * Ambil sender dari quoted message
 */
function getQuotedSender(msg) {
    const ctx = msg?.message?.extendedTextMessage?.contextInfo
    if (!ctx) return null
    return ctx.participant || ctx.remoteJid || null
}

/**
 * Ambil teks dari berbagai tipe pesan
 */
function getMessageText(msg) {
    const m = msg?.message
    if (!m) return ''
    return (
        m.conversation ||
        m.extendedTextMessage?.text ||
        m.imageMessage?.caption ||
        m.videoMessage?.caption ||
        m.documentMessage?.caption ||
        m.buttonsResponseMessage?.selectedDisplayText ||
        m.listResponseMessage?.title ||
        ''
    )
}

/**
 * Ambil ID media dari pesan (untuk bukti transfer foto)
 */
function getMediaInfo(msg) {
    const m = msg?.message
    if (!m) return null
    if (m.imageMessage) return { type: 'image', caption: m.imageMessage.caption || '' }
    if (m.documentMessage) return { type: 'document', fileName: m.documentMessage.fileName || '' }
    return null
}

/**
 * Buat teks progress bar (untuk menampilkan status transaksi)
 * @param {number} step - 0..total
 * @param {number} total
 */
function progressBar(step, total = 5) {
    const filled = Math.round((step / total) * 10)
    const empty  = 10 - filled
    return '█'.repeat(filled) + '░'.repeat(empty) + ` ${step}/${total}`
}

/**
 * Validasi nomor telepon Indonesia
 */
function isValidIndonesianPhone(phone) {
    const cleaned = String(phone).replace(/\D/g, '')
    const norm = LidConverter.normalizePhone(cleaned)
    return /^628[0-9]{7,12}$/.test(norm)
}

/**
 * Truncate teks panjang
 */
function truncate(text, maxLen = 50) {
    if (!text) return ''
    return text.length > maxLen ? text.slice(0, maxLen - 3) + '...' : text
}

/**
 * Generate ID transaksi manual (jika tidak pakai RekberManager)
 */
function generateTxId(prefix = 'RKB') {
    const ts  = Date.now().toString(36).toUpperCase()
    const rnd = Math.random().toString(36).slice(2, 6).toUpperCase()
    return `${prefix}-${ts}-${rnd}`
}

/**
 * Parse argumen dari teks pesan
 * Contoh: "!rekber @seller 500000 Beli akun ML" → { seller, amount, desc }
 */
function parseRekberArgs(args, mentionedJids = []) {
    let sellerInput = mentionedJids[0] || args[0]
    let amountStr   = mentionedJids.length > 0 ? args[1] : args[1]
    let desc        = (mentionedJids.length > 0 ? args.slice(2) : args.slice(2)).join(' ')

    const amount = amountStr
        ? parseFloat(String(amountStr).replace(/[^0-9.]/g, ''))
        : NaN

    return {
        sellerInput: sellerInput || null,
        amount:      isNaN(amount) ? null : amount,
        desc:        desc || 'Transaksi Rekber'
    }
}

module.exports = {
    formatRupiah,
    formatDate,
    formatJid,
    sleep,
    parsePhoneFromText,
    extractPhonesFromText,
    isQuotedMessage,
    getQuotedSender,
    getMessageText,
    getMediaInfo,
    progressBar,
    isValidIndonesianPhone,
    truncate,
    generateTxId,
    parseRekberArgs,
}

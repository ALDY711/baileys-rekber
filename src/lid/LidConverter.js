'use strict'

/**
 * LID Converter untuk Baileys Rekber
 * Mengkonversi LID (Linked Device ID / Phone Number Privacy ID) 
 * ke JID (Jabber ID) dan sebaliknya dari berbagai sumber
 */

class LidConverter {
    constructor() {
        // Cache pemetaan lid <-> jid
        this._lidToJid = new Map()   // lid:0 → 628xxx@s.whatsapp.net
        this._jidToLid = new Map()   // 628xxx@s.whatsapp.net → lid:0
        this._lidToPhone = new Map() // lid:0 → 628xxxxxxxx
        this._phoneToLid = new Map() // 628xxxxxxxx → lid:0
        this._contactCache = new Map()
    }

    // ─── NORMALIZE HELPERS ───────────────────────────────────────────────────

    /**
     * Normalisasi berbagai format JID / LID / nomor ke bentuk standar
     * Mendukung: 
     *   - LID    : "123456789:15@lid" / "123456789@lid" / "lid:123456789"
     *   - JID    : "628xxx@s.whatsapp.net" / "628xxx@c.us"
     *   - Phone  : "08xxx" / "628xxx" / "+628xxx" / "8xxx"
     *   - Group  : "120363xxx@g.us"
     */
    static normalize(input) {
        if (!input) return null
        input = String(input).trim()

        // Sudah JID standar WhatsApp
        if (input.endsWith('@s.whatsapp.net')) return input

        // Format LID standar
        if (input.endsWith('@lid')) return input

        // Format lama c.us → konversi
        if (input.endsWith('@c.us')) {
            return input.replace('@c.us', '@s.whatsapp.net')
        }

        // Group JID
        if (input.endsWith('@g.us')) return input

        // Format "lid:XXXXX" atau "lid:XXXXX:device"
        const lidPrefixMatch = input.match(/^lid:(\d+)(?::(\d+))?$/)
        if (lidPrefixMatch) {
            const device = lidPrefixMatch[2] ? `:${lidPrefixMatch[2]}` : ':0'
            return `${lidPrefixMatch[1]}${device}@lid`
        }

        // Format "XXXXX:device@lid" → sudah valid
        if (input.includes('@lid')) return input

        // Nomor telepon Indonesia & internasional
        const phoneClean = input.replace(/[\s\-\+\(\)]/g, '')
        if (/^\d+$/.test(phoneClean)) {
            const normalized = LidConverter.normalizePhone(phoneClean)
            return `${normalized}@s.whatsapp.net`
        }

        return input
    }

    /**
     * Normalisasi nomor telepon ke format internasional (tanpa +)
     */
    static normalizePhone(phone) {
        phone = String(phone).replace(/[\s\-\+\(\)]/g, '')

        // Indonesia: 08xxx → 628xxx
        if (phone.startsWith('08')) {
            return '62' + phone.slice(1)
        }
        // Indonesia: 8xxx (tanpa 0) → 628xxx
        if (phone.startsWith('8') && phone.length >= 9 && phone.length <= 13) {
            return '62' + phone
        }
        // Sudah ada 62
        if (phone.startsWith('62')) return phone

        // Negara lain dengan leading 0
        if (phone.startsWith('0')) return phone.slice(1)

        return phone
    }

    /**
     * Deteksi apakah string adalah LID
     */
    static isLid(input) {
        if (!input) return false
        const s = String(input)
        return s.endsWith('@lid') || s.startsWith('lid:') || /^\d+:\d+@lid$/.test(s)
    }

    /**
     * Deteksi apakah string adalah JID biasa
     */
    static isJid(input) {
        if (!input) return false
        const s = String(input)
        return s.endsWith('@s.whatsapp.net') || s.endsWith('@c.us')
    }

    /**
     * Deteksi apakah string adalah Group JID
     */
    static isGroup(input) {
        if (!input) return false
        return String(input).endsWith('@g.us')
    }

    /**
     * Ekstrak nomor dari JID/LID
     */
    static extractNumber(jidOrLid) {
        if (!jidOrLid) return null
        return String(jidOrLid).split('@')[0].split(':')[0]
    }

    // ─── CACHE MANAGEMENT ────────────────────────────────────────────────────

    /**
     * Daftarkan pasangan LID ↔ JID ke cache
     */
    register(lid, jid) {
        if (!lid || !jid) return this

        const normLid = LidConverter.normalize(lid)
        const normJid = LidConverter.normalize(jid)

        if (!normLid || !normJid) return this

        this._lidToJid.set(normLid, normJid)
        this._jidToLid.set(normJid, normLid)

        // Ekstrak & simpan nomor telepon
        const phone = LidConverter.extractNumber(normJid)
        if (phone) {
            this._lidToPhone.set(normLid, phone)
            this._phoneToLid.set(phone, normLid)
        }

        return this
    }

    /**
     * Daftarkan dari objek kontak WhatsApp
     */
    registerFromContact(contact) {
        if (!contact) return this
        const { id, lid, name, notify } = contact

        if (id && lid) {
            this.register(lid, id)
        }

        if (id) {
            this._contactCache.set(LidConverter.normalize(id), {
                jid: LidConverter.normalize(id),
                lid: lid ? LidConverter.normalize(lid) : null,
                name: name || notify || null
            })
        }

        return this
    }

    /**
     * Daftarkan batch dari array kontak
     */
    registerBatch(contacts = []) {
        for (const c of contacts) {
            this.registerFromContact(c)
        }
        return this
    }

    /**
     * Daftarkan dari contact-update event Baileys
     */
    registerFromContactUpdate(updates = []) {
        for (const update of updates) {
            this.registerFromContact(update)
        }
        return this
    }

    /**
     * Daftarkan dari message (participant fields)
     */
    registerFromMessage(msg) {
        try {
            const key = msg?.key
            if (!key) return this

            // Dari sender LID
            if (key.participant && key.participantLid) {
                this.register(key.participantLid, key.participant)
            }
            if (key.remoteJid && !LidConverter.isGroup(key.remoteJid)) {
                const senderLid = msg?.message?.senderKeyDistributionMessage?.groupId
                if (senderLid && LidConverter.isLid(senderLid)) {
                    this.register(senderLid, key.remoteJid)
                }
            }

            // Dari pushName & fromMe context
            const participant = key.participant || key.remoteJid
            const participantLid = key.participantLid

            if (participant && participantLid) {
                this.register(participantLid, participant)
            }
        } catch (_) {}
        return this
    }

    // ─── KONVERSI ────────────────────────────────────────────────────────────

    /**
     * Konversi LID → JID
     * @param {string} lid 
     * @returns {string|null}
     */
    lidToJid(lid) {
        if (!lid) return null
        const normLid = LidConverter.normalize(lid)
        return this._lidToJid.get(normLid) || null
    }

    /**
     * Konversi JID → LID
     * @param {string} jid
     * @returns {string|null}
     */
    jidToLid(jid) {
        if (!jid) return null
        const normJid = LidConverter.normalize(jid)
        return this._jidToLid.get(normJid) || null
    }

    /**
     * Konversi LID → Nomor Telepon
     * @param {string} lid
     * @returns {string|null}
     */
    lidToPhone(lid) {
        if (!lid) return null
        const normLid = LidConverter.normalize(lid)
        return this._lidToPhone.get(normLid) || null
    }

    /**
     * Konversi Nomor Telepon → LID
     * @param {string} phone
     * @returns {string|null}
     */
    phoneToLid(phone) {
        if (!phone) return null
        const normPhone = LidConverter.normalizePhone(String(phone))
        return this._phoneToLid.get(normPhone) || null
    }

    /**
     * Resolve apapun (LID/JID/phone) → JID
     * Fungsi utama yang paling sering dipakai
     */
    resolveToJid(input) {
        if (!input) return null
        const s = String(input).trim()

        // Sudah JID
        if (LidConverter.isJid(s)) return LidConverter.normalize(s)

        // LID → cari JID di cache
        if (LidConverter.isLid(s)) {
            return this.lidToJid(s)
        }

        // Nomor telepon → JID
        const phone = LidConverter.normalizePhone(s.replace(/\D/g, ''))
        if (phone) return `${phone}@s.whatsapp.net`

        return null
    }

    /**
     * Resolve apapun → LID (jika tersedia di cache)
     */
    resolveToLid(input) {
        if (!input) return null
        const s = String(input).trim()

        if (LidConverter.isLid(s)) return LidConverter.normalize(s)
        if (LidConverter.isJid(s)) return this.jidToLid(s)

        const phone = LidConverter.normalizePhone(s.replace(/\D/g, ''))
        if (phone) return this.phoneToLid(phone)

        return null
    }

    /**
     * Resolve ke objek lengkap { jid, lid, phone, name }
     */
    resolveAll(input) {
        if (!input) return null
        const jid = this.resolveToJid(input)
        const lid = jid ? this.jidToLid(jid) : (LidConverter.isLid(input) ? LidConverter.normalize(input) : null)
        const phone = jid ? LidConverter.extractNumber(jid) : this.lidToPhone(lid)
        const cached = jid ? this._contactCache.get(jid) : null

        return {
            jid,
            lid,
            phone,
            name: cached?.name || null,
            isResolved: !!jid
        }
    }

    /**
     * Normalisasi JID pesan untuk grup (participant bisa LID)
     * Mengembalikan JID yang benar untuk keperluan rekber
     */
    resolveParticipant(msg) {
        const key = msg?.key
        if (!key) return null

        const participant = key.participant || key.remoteJid
        const participantLid = key.participantLid

        if (participantLid && LidConverter.isLid(participantLid)) {
            // Coba resolve LID ke JID
            const resolvedJid = this.lidToJid(participantLid)
            if (resolvedJid) return resolvedJid

            // Fallback ke participant JID jika ada
            if (participant && !LidConverter.isLid(participant)) {
                return LidConverter.normalize(participant)
            }

            // Return LID jika tidak bisa resolve (akan di-resolve nanti)
            return participantLid
        }

        return participant ? LidConverter.normalize(participant) : null
    }

    // ─── STATS & DEBUG ───────────────────────────────────────────────────────

    getStats() {
        return {
            lidMappings: this._lidToJid.size,
            jidMappings: this._jidToLid.size,
            phoneMappings: this._lidToPhone.size,
            contactCache: this._contactCache.size
        }
    }

    clear() {
        this._lidToJid.clear()
        this._jidToLid.clear()
        this._lidToPhone.clear()
        this._phoneToLid.clear()
        this._contactCache.clear()
        return this
    }
}

module.exports = { LidConverter }

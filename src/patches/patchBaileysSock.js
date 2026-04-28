'use strict'

const { LidConverter } = require('../lid/LidConverter')

/**
 * patchBaileysSock
 * Meng-inject LID converter ke dalam instance socket Baileys
 * Sehingga semua event otomatis mengisi cache LID
 */
function patchBaileysSock(sock, options = {}) {
    const converter = options.converter || new LidConverter()
    const debug = options.debug || false

    const log = (...args) => debug && console.log('[LidPatch]', ...args)

    // ── 1. Patch contacts.upsert ──────────────────────────────────────────
    const origEmit = sock.ev.emit.bind(sock.ev)

    sock.ev.on('contacts.upsert', (contacts) => {
        converter.registerBatch(contacts)
        log(`contacts.upsert: registered ${contacts.length} contacts`)
    })

    sock.ev.on('contacts.update', (updates) => {
        converter.registerFromContactUpdate(updates)
        log(`contacts.update: updated ${updates.length} contacts`)
    })

    // ── 2. Patch messages.upsert ──────────────────────────────────────────
    sock.ev.on('messages.upsert', ({ messages }) => {
        for (const msg of messages) {
            converter.registerFromMessage(msg)
        }
    })

    // ── 3. Patch group-participants.update ────────────────────────────────
    sock.ev.on('group-participants.update', ({ id, participants, participantLids, action }) => {
        if (participantLids && participants) {
            const lids = Array.isArray(participantLids) ? participantLids : [participantLids]
            const jids = Array.isArray(participants) ? participants : [participants]
            lids.forEach((lid, i) => {
                if (lid && jids[i]) {
                    converter.register(lid, jids[i])
                    log(`group-participant mapped: ${lid} ↔ ${jids[i]}`)
                }
            })
        }
    })

    // ── 4. Patch sendMessage untuk otomatis resolve LID → JID ────────────
    const origSendMessage = sock.sendMessage.bind(sock)
    sock.sendMessage = async (jid, content, options = {}) => {
        // Jika jid adalah LID, coba resolve ke JID
        if (LidConverter.isLid(jid)) {
            const resolved = converter.lidToJid(jid)
            if (resolved) {
                log(`sendMessage: resolved LID ${jid} → ${resolved}`)
                jid = resolved
            }
        }
        return origSendMessage(jid, content, options)
    }

    // ── 5. Tambahkan converter ke sock ────────────────────────────────────
    sock.lidConverter = converter

    /**
     * Helper: resolve JID / LID / nomor ke JID
     */
    sock.resolveJid = (input) => converter.resolveToJid(input)

    /**
     * Helper: resolve sender dari pesan (mendukung LID participant)
     */
    sock.resolveSender = (msg) => converter.resolveParticipant(msg)

    /**
     * Helper: resolve semua info dari input
     */
    sock.resolveAll = (input) => converter.resolveAll(input)

    log('Baileys socket berhasil di-patch dengan LID Converter')
    return sock
}

module.exports = { patchBaileysSock }

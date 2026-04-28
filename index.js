'use strict'

/**
 * baileys-rekber
 * Modifikasi Baileys untuk bot rekber dengan LID Converter
 * 
 * @version 1.0.0
 * @author  ALDY
 * @license MIT
 */

// ── Tampilkan banner ALDY saat pertama kali di-import ────────────────────────
const { showBanner } = require('./src/utils/banner')
showBanner()

// ── Core Baileys (re-export semua dari original) ──────────────────────────────
const Baileys = require('@whiskeysockets/baileys')

// ── LID ───────────────────────────────────────────────────────────────────────
const { LidConverter }      = require('./src/lid/LidConverter')

// ── Patches ───────────────────────────────────────────────────────────────────
const { patchBaileysSock }  = require('./src/patches/patchBaileysSock')

// ── Rekber ────────────────────────────────────────────────────────────────────
const { RekberManager, RekberStatus } = require('./src/rekber/RekberManager')
const { RekberBot }         = require('./src/rekber/RekberBot')

// ── Utils ─────────────────────────────────────────────────────────────────────
const helpers               = require('./src/utils/helpers')
const { RekberStorage }     = require('./src/utils/RekberStorage')

// ─────────────────────────────────────────────────────────────────────────────

/**
 * createRekberBot
 * Factory utama - buat bot rekber siap pakai dari nol
 */
async function createRekberBot(options = {}) {
    const {
        sessionDir     = './auth_info',
        dataDir        = './rekber-data',
        adminPhone     = null,
        prefix         = '!',
        feePercent     = 0,
        feeFixed       = 0,
        debug          = false,
        usePairingCode = false,
        phoneNumber    = null,
        baileysOptions = {},
    } = options

    const { state, saveCreds } = await Baileys.useMultiFileAuthState(sessionDir)

    const sock = Baileys.makeWASocket({
        auth:              state,
        printQRInTerminal: !usePairingCode,
        ...baileysOptions,
    })

    sock.ev.on('creds.update', saveCreds)

    if (usePairingCode && phoneNumber && !sock.authState.creds.registered) {
        const code = await sock.requestPairingCode(
            helpers.parsePhoneFromText(phoneNumber) || phoneNumber
        )
        console.log(`\n\x1b[34m\x1b[1m[ALDY]\x1b[0m Pairing Code: \x1b[1m${code}\x1b[0m\n`)
    }

    patchBaileysSock(sock, { debug })

    const storage = new RekberStorage(dataDir)
    const rekberBot = new RekberBot(sock, { prefix, adminPhone, feePercent, feeFixed })

    storage.attachToManager(rekberBot.rekber)

    sock.ev.on('messages.upsert', async (m) => {
        await rekberBot.handleMessages(m)
    })

    setInterval(() => {
        storage.saveLidMappings(sock.lidConverter)
    }, 5 * 60 * 1000)

    return { sock, rekberBot, lidConverter: sock.lidConverter, storage }
}

// ─── Re-export semua ─────────────────────────────────────────────────────────

module.exports = {
    createRekberBot,
    LidConverter,
    RekberManager,
    RekberBot,
    RekberStorage,
    RekberStatus,
    patchBaileysSock,
    ...helpers,
    ...Baileys,
}

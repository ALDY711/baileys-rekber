'use strict'

const fs   = require('fs')
const path = require('path')

/**
 * RekberStorage
 * Menyimpan data transaksi & LID mapping ke file JSON
 * agar tidak hilang saat bot restart
 */
class RekberStorage {
    /**
     * @param {string} dataDir - Direktori penyimpanan data (default: './rekber-data')
     */
    constructor(dataDir = './rekber-data') {
        this.dataDir    = path.resolve(dataDir)
        this.txFile     = path.join(this.dataDir, 'transactions.json')
        this.lidFile    = path.join(this.dataDir, 'lid-mappings.json')
        this.configFile = path.join(this.dataDir, 'config.json')

        this._ensureDir()
    }

    _ensureDir() {
        if (!fs.existsSync(this.dataDir)) {
            fs.mkdirSync(this.dataDir, { recursive: true })
        }
    }

    _readJson(filePath, fallback = {}) {
        try {
            if (!fs.existsSync(filePath)) return fallback
            const raw = fs.readFileSync(filePath, 'utf-8')
            return JSON.parse(raw)
        } catch (_) {
            return fallback
        }
    }

    _writeJson(filePath, data) {
        try {
            fs.writeFileSync(filePath, JSON.stringify(data, null, 2), 'utf-8')
            return true
        } catch (e) {
            console.error('[RekberStorage] Gagal simpan:', e.message)
            return false
        }
    }

    // ─── TRANSAKSI ────────────────────────────────────────────────────────────

    /**
     * Load semua transaksi dari file
     * @returns {Map<string, object>}
     */
    loadTransactions() {
        const data = this._readJson(this.txFile, {})
        const map  = new Map()
        for (const [id, tx] of Object.entries(data)) {
            map.set(id, tx)
        }
        return map
    }

    /**
     * Simpan semua transaksi ke file
     * @param {Map<string, object>} transactions
     */
    saveTransactions(transactions) {
        const obj = {}
        for (const [id, tx] of transactions.entries()) {
            obj[id] = tx
        }
        return this._writeJson(this.txFile, obj)
    }

    /**
     * Simpan satu transaksi (incremental update)
     */
    saveSingleTransaction(tx) {
        const data = this._readJson(this.txFile, {})
        data[tx.id] = tx
        return this._writeJson(this.txFile, data)
    }

    /**
     * Hapus transaksi dari storage
     */
    deleteTransaction(txId) {
        const data = this._readJson(this.txFile, {})
        delete data[txId]
        return this._writeJson(this.txFile, data)
    }

    // ─── LID MAPPINGS ─────────────────────────────────────────────────────────

    /**
     * Load mapping LID ↔ JID dari file
     * @returns {{ lidToJid: object, jidToLid: object, lidToPhone: object, phoneToLid: object }}
     */
    loadLidMappings() {
        return this._readJson(this.lidFile, {
            lidToJid:   {},
            jidToLid:   {},
            lidToPhone: {},
            phoneToLid: {},
        })
    }

    /**
     * Simpan semua mapping LID dari LidConverter ke file
     * @param {import('../lid/LidConverter').LidConverter} converter
     */
    saveLidMappings(converter) {
        const data = {
            lidToJid:   Object.fromEntries(converter._lidToJid),
            jidToLid:   Object.fromEntries(converter._jidToLid),
            lidToPhone: Object.fromEntries(converter._lidToPhone),
            phoneToLid: Object.fromEntries(converter._phoneToLid),
        }
        return this._writeJson(this.lidFile, data)
    }

    /**
     * Restore LID mappings ke LidConverter dari file
     * @param {import('../lid/LidConverter').LidConverter} converter
     */
    restoreLidMappings(converter) {
        const data = this.loadLidMappings()
        for (const [k, v] of Object.entries(data.lidToJid  || {})) converter._lidToJid.set(k, v)
        for (const [k, v] of Object.entries(data.jidToLid  || {})) converter._jidToLid.set(k, v)
        for (const [k, v] of Object.entries(data.lidToPhone|| {})) converter._lidToPhone.set(k, v)
        for (const [k, v] of Object.entries(data.phoneToLid|| {})) converter._phoneToLid.set(k, v)
        return converter
    }

    // ─── CONFIG ───────────────────────────────────────────────────────────────

    loadConfig() {
        return this._readJson(this.configFile, {})
    }

    saveConfig(config) {
        const existing = this.loadConfig()
        return this._writeJson(this.configFile, { ...existing, ...config })
    }

    // ─── INTEGRASI DENGAN REKBERMANAGER ───────────────────────────────────────

    /**
     * Attach storage ke RekberManager:
     * - Restore data lama saat start
     * - Auto-save setiap ada perubahan transaksi
     * @param {import('../rekber/RekberManager').RekberManager} manager
     */
    attachToManager(manager) {
        // Restore transaksi lama
        const savedTx = this.loadTransactions()
        if (savedTx.size > 0) {
            manager.transactions = savedTx
            // Rebuild userTx index
            for (const tx of savedTx.values()) {
                if (tx.buyer)  {
                    if (!manager.userTx.has(tx.buyer))  manager.userTx.set(tx.buyer, new Set())
                    manager.userTx.get(tx.buyer).add(tx.id)
                }
                if (tx.seller) {
                    if (!manager.userTx.has(tx.seller)) manager.userTx.set(tx.seller, new Set())
                    manager.userTx.get(tx.seller).add(tx.id)
                }
            }
            console.log(`[RekberStorage] Loaded ${savedTx.size} transaksi dari file`)
        }

        // Restore LID mappings
        this.restoreLidMappings(manager.converter)

        // Auto-save saat ada event perubahan transaksi
        const saveOnEvent = (tx) => {
            this.saveSingleTransaction(tx)
            this.saveLidMappings(manager.converter)
        }

        manager.on('created',   saveOnEvent)
        manager.on('agreed',    saveOnEvent)
        manager.on('paid',      saveOnEvent)
        manager.on('confirmed', saveOnEvent)
        manager.on('completed', saveOnEvent)
        manager.on('disputed',  saveOnEvent)
        manager.on('cancelled', saveOnEvent)
        manager.on('refunded',  saveOnEvent)

        return this
    }

    /**
     * Backup semua data ke file .bak
     */
    backup() {
        const ts = new Date().toISOString().replace(/[:.]/g, '-')
        const txBak  = this.txFile  + `.${ts}.bak`
        const lidBak = this.lidFile + `.${ts}.bak`

        try {
            if (fs.existsSync(this.txFile))  fs.copyFileSync(this.txFile,  txBak)
            if (fs.existsSync(this.lidFile)) fs.copyFileSync(this.lidFile, lidBak)
            console.log('[RekberStorage] Backup selesai:', ts)
            return true
        } catch (e) {
            console.error('[RekberStorage] Backup gagal:', e.message)
            return false
        }
    }

    /**
     * Hapus transaksi lama yang sudah selesai (DONE/CANCELLED/REFUNDED) lebih dari N hari
     * @param {number} olderThanDays
     */
    cleanup(olderThanDays = 30) {
        const data     = this._readJson(this.txFile, {})
        const cutoff   = Date.now() - olderThanDays * 24 * 60 * 60 * 1000
        const doneStatus = ['DONE', 'CANCELLED', 'REFUNDED']
        let   removed  = 0

        for (const [id, tx] of Object.entries(data)) {
            if (doneStatus.includes(tx.status) && tx.updatedAt < cutoff) {
                delete data[id]
                removed++
            }
        }

        if (removed > 0) {
            this._writeJson(this.txFile, data)
            console.log(`[RekberStorage] Cleanup: hapus ${removed} transaksi lama`)
        }

        return removed
    }

    getStats() {
        const txData  = this._readJson(this.txFile, {})
        const lidData = this.loadLidMappings()
        return {
            totalTransactions: Object.keys(txData).length,
            lidMappings:       Object.keys(lidData.lidToJid).length,
            dataDir:           this.dataDir,
        }
    }
}

module.exports = { RekberStorage }

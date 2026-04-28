'use strict'

const { LidConverter }               = require('../src/lid/LidConverter')
const { RekberManager, RekberStatus } = require('../src/rekber/RekberManager')

let passed = 0
let failed = 0

function assert(label, condition) {
    if (condition) {
        console.log(`  ✅ ${label}`)
        passed++
    } else {
        console.error(`  ❌ FAIL: ${label}`)
        failed++
    }
}

function section(title) {
    console.log(`\n══ ${title} ══`)
}

// ─────────────────────────────────────────────────────────────────────────────
section('LidConverter - normalize')

assert('JID sudah valid tetap sama',
    LidConverter.normalize('628123456789@s.whatsapp.net') === '628123456789@s.whatsapp.net')

assert('c.us → s.whatsapp.net',
    LidConverter.normalize('628123456789@c.us') === '628123456789@s.whatsapp.net')

assert('LID standar tetap sama',
    LidConverter.normalize('123456789:0@lid') === '123456789:0@lid')

assert('Format lid:XXXXX',
    LidConverter.normalize('lid:123456789') === '123456789:0@lid')

assert('Format lid:XXXXX:2',
    LidConverter.normalize('lid:123456789:2') === '123456789:2@lid')

assert('Nomor 08xxx → JID',
    LidConverter.normalize('081234567890') === '6281234567890@s.whatsapp.net')

assert('Nomor 628xxx → JID',
    LidConverter.normalize('6281234567890') === '6281234567890@s.whatsapp.net')

assert('+628xxx → JID',
    LidConverter.normalize('+6281234567890') === '6281234567890@s.whatsapp.net')

// ─────────────────────────────────────────────────────────────────────────────
section('LidConverter - normalizePhone')

assert('08xxx → 628xxx', LidConverter.normalizePhone('081234567890') === '6281234567890')
assert('8xxx  → 628xxx', LidConverter.normalizePhone('81234567890')  === '6281234567890')
assert('628xxx tetap',   LidConverter.normalizePhone('6281234567890') === '6281234567890')

// ─────────────────────────────────────────────────────────────────────────────
section('LidConverter - isLid / isJid / isGroup')

assert('isLid: @lid',        LidConverter.isLid('123:0@lid'))
assert('isLid: lid:prefix',  LidConverter.isLid('lid:12345'))
assert('isJid: s.whatsapp',  LidConverter.isJid('628xxx@s.whatsapp.net'))
assert('isJid: c.us',        LidConverter.isJid('628xxx@c.us'))
assert('isGroup: g.us',      LidConverter.isGroup('120363xxx@g.us'))
assert('bukan group jika s.whatsapp', !LidConverter.isGroup('628@s.whatsapp.net'))

// ─────────────────────────────────────────────────────────────────────────────
section('LidConverter - register & resolve')

const conv = new LidConverter()
conv.register('111111:0@lid', '6281111111111@s.whatsapp.net')
conv.register('222222:0@lid', '6282222222222@s.whatsapp.net')

assert('lidToJid berhasil', conv.lidToJid('111111:0@lid') === '6281111111111@s.whatsapp.net')
assert('jidToLid berhasil', conv.jidToLid('6281111111111@s.whatsapp.net') === '111111:0@lid')
assert('lidToPhone berhasil', conv.lidToPhone('111111:0@lid') === '6281111111111')
assert('phoneToLid berhasil', conv.phoneToLid('6281111111111') === '111111:0@lid')

assert('resolveToJid dari LID',   conv.resolveToJid('111111:0@lid') === '6281111111111@s.whatsapp.net')
assert('resolveToJid dari phone', conv.resolveToJid('081111111111') === '6281111111111@s.whatsapp.net')
assert('resolveToJid dari JID',   conv.resolveToJid('6281111111111@s.whatsapp.net') === '6281111111111@s.whatsapp.net')

assert('resolveAll JID ada',  conv.resolveAll('111111:0@lid')?.jid  === '6281111111111@s.whatsapp.net')
assert('resolveAll LID ada',  conv.resolveAll('6281111111111@s.whatsapp.net')?.lid === '111111:0@lid')

// ─────────────────────────────────────────────────────────────────────────────
section('LidConverter - registerFromContact')

const conv2 = new LidConverter()
conv2.registerFromContact({ id: '6283333333333@s.whatsapp.net', lid: '333333:0@lid', name: 'Budi' })

assert('registerFromContact: lidToJid', conv2.lidToJid('333333:0@lid') === '6283333333333@s.whatsapp.net')
assert('registerFromContact: name cache', conv2.resolveAll('333333:0@lid')?.name === 'Budi')

// ─────────────────────────────────────────────────────────────────────────────
section('RekberManager - create & flow')

const mgr = new RekberManager(conv)

const tx = mgr.create({
    buyer:  '6281111111111@s.whatsapp.net',
    seller: '6282222222222@s.whatsapp.net',
    amount: 500000,
    desc:   'Test item'
})

assert('TX dibuat', !!tx.id)
assert('Status awal PENDING', tx.status === RekberStatus.PENDING)
assert('Amount benar', tx.amount === 500000)

mgr.agree(tx.id, '6281111111111@s.whatsapp.net')
assert('Buyer agree', mgr.get(tx.id).buyerAgreed === true)
assert('Belum AGREED (seller belum)', mgr.get(tx.id).status === RekberStatus.PENDING)

mgr.agree(tx.id, '6282222222222@s.whatsapp.net')
assert('Status AGREED setelah keduanya setuju', mgr.get(tx.id).status === RekberStatus.AGREED)

mgr.confirmPayment(tx.id, '6281111111111@s.whatsapp.net', 'bukti-123')
assert('Status PAID', mgr.get(tx.id).status === RekberStatus.PAID)
assert('Bukti tersimpan', mgr.get(tx.id).paymentProof === 'bukti-123')

mgr.confirmReceived(tx.id, '6281111111111@s.whatsapp.net')
assert('Status CONFIRMED', mgr.get(tx.id).status === RekberStatus.CONFIRMED)

mgr.complete(tx.id, '6281111111111@s.whatsapp.net')
assert('Status DONE', mgr.get(tx.id).status === RekberStatus.DONE)

// ─────────────────────────────────────────────────────────────────────────────
section('RekberManager - resolve LID saat create')

const txLid = mgr.create({
    buyer:  '111111:0@lid',    // LID buyer
    seller: '6282222222222@s.whatsapp.net',
    amount: 100000,
    desc:   'Test LID resolve'
})

assert('Buyer LID di-resolve ke JID', txLid.buyer === '6281111111111@s.whatsapp.net')

// ─────────────────────────────────────────────────────────────────────────────
section('RekberManager - dispute & cancel')

const tx2 = mgr.create({
    buyer:  '6281111111111@s.whatsapp.net',
    seller: '6282222222222@s.whatsapp.net',
    amount: 200000,
    desc:   'Test dispute'
})
mgr.dispute(tx2.id, '6281111111111@s.whatsapp.net', 'Barang tidak sesuai')
assert('Status DISPUTED', mgr.get(tx2.id).status === RekberStatus.DISPUTED)

const tx3 = mgr.create({
    buyer:  '6281111111111@s.whatsapp.net',
    seller: '6282222222222@s.whatsapp.net',
    amount: 300000,
    desc:   'Test cancel'
})
mgr.cancel(tx3.id, '6281111111111@s.whatsapp.net', 'Tidak jadi')
assert('Status CANCELLED', mgr.get(tx3.id).status === RekberStatus.CANCELLED)

// ─────────────────────────────────────────────────────────────────────────────
section('RekberManager - getByUser')

const userTx = mgr.getByUser('6281111111111@s.whatsapp.net')
assert('getByUser mengembalikan array', Array.isArray(userTx))
assert('getByUser ada isinya', userTx.length > 0)

// ─────────────────────────────────────────────────────────────────────────────
section('LidConverter - stats & clear')

const stats = conv.getStats()
assert('Stats ada lidMappings', typeof stats.lidMappings === 'number')
conv.clear()
assert('Clear: lidMappings = 0', conv.getStats().lidMappings === 0)

// ─────────────────────────────────────────────────────────────────────────────
console.log(`\n${'─'.repeat(40)}`)
console.log(`Hasil: ${passed} passed, ${failed} failed`)
if (failed === 0) {
    console.log('🎉 Semua test berhasil!\n')
    process.exit(0)
} else {
    console.error('💥 Ada test yang gagal!\n')
    process.exit(1)
}

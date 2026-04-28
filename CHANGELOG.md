# Changelog

Semua perubahan penting pada project ini didokumentasikan di file ini.

Format mengikuti [Keep a Changelog](https://keepachangelog.com/en/1.0.0/).

---

## [1.0.0] - 2025-01-01

### ✨ Fitur Baru
- **LidConverter** — Konversi LID ↔ JID ↔ Phone dari sumber manapun
  - Normalisasi otomatis semua format input (LID, JID, `c.us`, nomor telepon Indonesia)
  - Auto-cache dari event `contacts.upsert`, `contacts.update`, `messages.upsert`, `group-participants.update`
  - Resolve dari nomor `08xxx`, `628xxx`, `+628xxx`, `lid:XXXXX`, `XXXXX:device@lid`
- **RekberManager** — Engine transaksi rekber lengkap
  - Flow: `PENDING → AGREED → PAID → CONFIRMED → DONE`
  - Support sengketa (`DISPUTED`) dan refund (`REFUNDED`)
  - Kalkulasi fee otomatis (persentase + tetap)
  - Event emitter untuk setiap perubahan status
- **RekberBot** — Handler command WhatsApp siap pakai
  - Command: `!rekber`, `!setuju`, `!bayar`, `!terima`, `!selesai`, `!sengketa`, `!batal`, `!cektx`, `!txsaya`
  - Mendukung input: @mention, nomor telepon, LID, JID
  - Notifikasi otomatis ke buyer & seller
- **RekberStorage** — Persistent storage JSON
  - Auto-save transaksi & LID mapping ke file
  - Restore data saat bot restart
  - Fitur backup & cleanup otomatis
- **patchBaileysSock** — Patch manual untuk socket Baileys existing
- **TypeScript definitions** — File `.d.ts` lengkap
- **Unit tests** — 45 test semua lulus
- **Factory `createRekberBot`** — Setup bot rekber dalam satu fungsi

### 📦 Dependencies
- `@whiskeysockets/baileys` ^6.7.16

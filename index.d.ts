// baileys-rekber - Type Definitions
// Re-exports semua tipe dari @whiskeysockets/baileys

export * from '@whiskeysockets/baileys'

// ─── LID Converter ───────────────────────────────────────────────────────────

export interface ResolvedContact {
    jid:        string | null
    lid:        string | null
    phone:      string | null
    name:       string | null
    isResolved: boolean
}

export interface LidStats {
    lidMappings:   number
    jidMappings:   number
    phoneMappings: number
    contactCache:  number
}

export interface ContactEntry {
    id?:     string
    lid?:    string
    name?:   string
    notify?: string
}

export declare class LidConverter {
    constructor()

    // Static helpers
    static normalize(input: string): string | null
    static normalizePhone(phone: string): string
    static isLid(input: string): boolean
    static isJid(input: string): boolean
    static isGroup(input: string): boolean
    static extractNumber(jidOrLid: string): string | null

    // Cache management
    register(lid: string, jid: string): this
    registerFromContact(contact: ContactEntry): this
    registerBatch(contacts: ContactEntry[]): this
    registerFromContactUpdate(updates: ContactEntry[]): this
    registerFromMessage(msg: any): this

    // Conversion
    lidToJid(lid: string): string | null
    jidToLid(jid: string): string | null
    lidToPhone(lid: string): string | null
    phoneToLid(phone: string): string | null

    // Resolve
    resolveToJid(input: string): string | null
    resolveToLid(input: string): string | null
    resolveAll(input: string): ResolvedContact | null
    resolveParticipant(msg: any): string | null

    // Utils
    getStats(): LidStats
    clear(): this
}

// ─── Rekber ──────────────────────────────────────────────────────────────────

export type RekberStatusType =
    | 'PENDING'
    | 'AGREED'
    | 'PAID'
    | 'CONFIRMED'
    | 'DONE'
    | 'DISPUTED'
    | 'CANCELLED'
    | 'REFUNDED'

export declare const RekberStatus: {
    PENDING:   'PENDING'
    AGREED:    'AGREED'
    PAID:      'PAID'
    CONFIRMED: 'CONFIRMED'
    DONE:      'DONE'
    DISPUTED:  'DISPUTED'
    CANCELLED: 'CANCELLED'
    REFUNDED:  'REFUNDED'
}

export interface RekberHistory {
    status: RekberStatusType
    at:     number
    by:     string
}

export interface RekberNote {
    by:   string
    text: string
    at:   number
}

export interface RekberTransaction {
    id:           string
    buyer:        string
    seller:       string
    amount:       number
    fee:          number
    totalAmount:  number
    desc:         string
    status:       RekberStatusType
    groupJid:     string | null
    createdBy:    string
    createdAt:    number
    updatedAt:    number
    expireAt:     number
    history:      RekberHistory[]
    buyerAgreed:  boolean
    sellerAgreed: boolean
    paymentProof: string | null
    notes:        RekberNote[]
}

export interface RekberManagerOptions {
    currency?:      string
    feePercent?:    number
    feeFixed?:      number
    adminJid?:      string | null
    autoExpireMs?:  number
}

export interface CreateTxParams {
    buyer:      string
    seller:     string
    amount:     number
    desc?:      string
    groupJid?:  string
    createdBy?: string
}

export declare class RekberManager {
    constructor(lidConverter: LidConverter, options?: RekberManagerOptions)

    transactions: Map<string, RekberTransaction>
    converter:    LidConverter
    options:      Required<RekberManagerOptions>

    create(params: CreateTxParams): RekberTransaction
    agree(txId: string, byUser: string): RekberTransaction
    confirmPayment(txId: string, byUser: string, proof?: string | null): RekberTransaction
    confirmReceived(txId: string, byUser: string): RekberTransaction
    complete(txId: string, byUser: string): RekberTransaction
    dispute(txId: string, byUser: string, reason?: string): RekberTransaction
    cancel(txId: string, byUser: string, reason?: string): RekberTransaction
    refund(txId: string, byAdmin: string, reason?: string): RekberTransaction

    get(txId: string): RekberTransaction | null
    getByUser(userInput: string): RekberTransaction[]
    getActiveByUser(userInput: string): RekberTransaction[]
    getAll(): RekberTransaction[]
    getByStatus(status: RekberStatusType): RekberTransaction[]
    formatTx(txId: string): string

    on(event: 'created' | 'agreed' | 'paid' | 'confirmed' | 'completed' | 'disputed' | 'cancelled' | 'refunded', listener: (tx: RekberTransaction, ...args: any[]) => void): this
}

// ─── RekberBot ────────────────────────────────────────────────────────────────

export interface RekberBotOptions {
    prefix?:      string
    adminPhone?:  string
    feePercent?:  number
    feeFixed?:    number
}

export declare class RekberBot {
    constructor(sock: any, options?: RekberBotOptions)
    rekber:    RekberManager
    converter: LidConverter
    sock:      any
    prefix:    string

    handleMessages(param: { messages: any[] }): Promise<void>
}

// ─── Storage ─────────────────────────────────────────────────────────────────

export interface StorageStats {
    totalTransactions: number
    lidMappings:       number
    dataDir:           string
}

export declare class RekberStorage {
    constructor(dataDir?: string)

    loadTransactions(): Map<string, RekberTransaction>
    saveTransactions(transactions: Map<string, RekberTransaction>): boolean
    saveSingleTransaction(tx: RekberTransaction): boolean
    loadLidMappings(): object
    saveLidMappings(converter: LidConverter): boolean
    restoreLidMappings(converter: LidConverter): LidConverter
    attachToManager(manager: RekberManager): this
    backup(): boolean
    cleanup(olderThanDays?: number): number
    getStats(): StorageStats
}

// ─── Patch ────────────────────────────────────────────────────────────────────

export interface PatchOptions {
    converter?: LidConverter
    debug?:     boolean
}

export declare function patchBaileysSock(sock: any, options?: PatchOptions): any

// ─── Factory ──────────────────────────────────────────────────────────────────

export interface CreateRekberBotOptions {
    sessionDir?:     string
    dataDir?:        string
    adminPhone?:     string
    prefix?:         string
    feePercent?:     number
    feeFixed?:       number
    debug?:          boolean
    usePairingCode?: boolean
    phoneNumber?:    string
    baileysOptions?: object
}

export interface CreateRekberBotResult {
    sock:         any
    rekberBot:    RekberBot
    lidConverter: LidConverter
    storage:      RekberStorage
}

export declare function createRekberBot(options?: CreateRekberBotOptions): Promise<CreateRekberBotResult>

// ─── Helpers ─────────────────────────────────────────────────────────────────

export declare function formatRupiah(amount: number): string
export declare function formatDate(ts: number): string
export declare function formatJid(jid: string): string
export declare function sleep(ms: number): Promise<void>
export declare function parsePhoneFromText(text: string): string | null
export declare function extractPhonesFromText(text: string): string[]
export declare function isQuotedMessage(msg: any): boolean
export declare function getQuotedSender(msg: any): string | null
export declare function getMessageText(msg: any): string
export declare function isValidIndonesianPhone(phone: string): boolean
export declare function truncate(text: string, maxLen?: number): string
export declare function generateTxId(prefix?: string): string
export declare function parseRekberArgs(args: string[], mentionedJids?: string[]): {
    sellerInput: string | null
    amount:      number | null
    desc:        string
}

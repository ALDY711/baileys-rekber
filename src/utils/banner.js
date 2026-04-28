'use strict'

const BLUE  = '\x1b[34m'
const CYAN  = '\x1b[36m'
const BOLD  = '\x1b[1m'
const DIM   = '\x1b[2m'
const RESET = '\x1b[0m'
const WHITE = '\x1b[97m'

const pkg = require('../../package.json')

const ART = [
  '   ███████╗ ██╗      ██████╗  ██╗   ██╗',
  '   ██╔══██║ ██║     ██╔═══██╗ ╚██╗ ██╔╝',
  '   ███████║ ██║     ██║   ██║  ╚████╔╝ ',
  '   ██╔══██║ ██║     ██║   ██║   ╚██╔╝  ',
  '   ██║  ██║ ███████╗╚██████╔╝   ██║    ',
  '   ╚═╝  ╚═╝ ╚══════╝ ╚═════╝    ╚═╝   ',
]

function showBanner() {
  const tty = process.stdout.isTTY && process.env.TERM !== 'dumb'

  if (tty) {
    let out = '\n'
    for (const line of ART) out += BLUE + BOLD + line + RESET + '\n'
    out += CYAN + '  ─────────────────────────────────────' + RESET + '\n'
    out += WHITE + '   baileys-rekber ' + DIM + 'by' + RESET + BLUE + BOLD + ' ALDY' + RESET
    out += WHITE + '  v' + pkg.version + RESET + '\n'
    out += DIM   + '   WhatsApp Rekber Bot + LID Converter' + RESET + '\n'
    out += CYAN  + '  ─────────────────────────────────────' + RESET + '\n\n'
    process.stdout.write(out)
  } else {
    process.stdout.write('\n  [ALDY] baileys-rekber v' + pkg.version + '\n\n')
  }
}

module.exports = { showBanner }

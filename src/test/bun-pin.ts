import { readFileSync } from 'node:fs'

// Bun 1.4.5 hangs forever on PriceListTab.test.tsx while its memory grows, so
// any version but the one in package.json stops here.
const pinned = /"packageManager": "bun@([^"]+)"/.exec(readFileSync('package.json', 'utf8'))?.[1]

if (Bun.version !== pinned) {
  process.stderr.write(
    `Los tests necesitan bun@${pinned} y este es ${Bun.version} (${process.execPath}).\n` +
      'Corré: eval "$(./scripts/ci/install-bun.sh)"\n',
  )
  process.exit(1)
}

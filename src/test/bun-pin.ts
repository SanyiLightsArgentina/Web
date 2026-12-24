import { readFileSync } from 'node:fs'
import path from 'node:path'

// Stable Bun hangs forever on PriceListTab.test.tsx while its memory grows, so
// any build but the pinned one stops here. The canary reports another version
// at runtime; the npm package around the binary has the one we pin.
interface PackageJson {
  packageManager?: string
  version?: string
}

const isPackageJson = (value: unknown): value is PackageJson =>
  typeof value === 'object' && value !== null

function readPackage(file: string): PackageJson {
  try {
    const parsed: unknown = JSON.parse(readFileSync(file, 'utf8'))
    return isPackageJson(parsed) ? parsed : {}
  } catch {
    return {}
  }
}

const pinned = readPackage('package.json').packageManager?.replace(/^bun@/, '')
const { version } = readPackage(path.join(path.dirname(process.execPath), '..', 'package.json'))

// npm may add the build to the version, as in 1.4.5-canary.20261204.1+39b4945.
if (version?.split('+')[0] !== pinned) {
  process.stderr.write(
    `Los tests necesitan bun@${pinned} y este es ${version ?? Bun.version} (${process.execPath}).\n` +
      'Corré: eval "$(./scripts/ci/install-bun.sh)"\n',
  )
  process.exit(1)
}

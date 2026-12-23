// Manages panel accounts in D1, as scripts/panel-user.mjs does in Supabase Auth.
// The panel itself manages sellers; this is how an admin account is created or
// gets a new password. Env: CLOUDFLARE_API_TOKEN, CLOUDFLARE_ACCOUNT_ID.
//
//   node scripts/d1-panel-user.mjs --env production create juan admin
//   node scripts/d1-panel-user.mjs --env production reset|disable|enable juan
//   node scripts/d1-panel-user.mjs --env production list
//
// create and reset print a new random password once; send it to the person privately.
import crypto from 'node:crypto'
import { PANEL_USERNAME, generatePassword, hashPassword } from '../apps/api/src/auth.js'
import { d1Query } from './d1.mjs'

const [, env, command, username, role] = process.argv.slice(2)

async function run() {
  if (process.argv[2] !== '--env') {
    throw new Error('Start with --env staging or --env production.')
  }
  const query = d1Query(env)
  if (command === 'list') {
    for (const user of await query(
      'SELECT username, role, disabled FROM users ORDER BY username',
    )) {
      console.log(`${user.username}\t${user.role}${user.disabled ? '\tdisabled' : ''}`)
    }
    return
  }
  if (!PANEL_USERNAME.test(username ?? '')) {
    throw new Error('The username needs 2 to 40 lowercase letters, numbers, "-" or "_".')
  }
  if (command === 'create') {
    if (!['admin', 'seller'].includes(role)) {
      throw new Error('The role must be admin or seller.')
    }
    const password = generatePassword()
    await query(
      'INSERT INTO users (id, username, password_hash, role, created_at) VALUES (?, ?, ?, ?, ?)',
      [crypto.randomUUID(), username, await hashPassword(password), role, new Date().toISOString()],
    )
    console.log(`Created ${role} "${username}". Password: ${password}`)
    return
  }
  const update = async (column, value) => {
    const rows = await query(`UPDATE users SET ${column} = ? WHERE username = ? RETURNING id`, [
      value,
      username,
    ])
    if (!rows.length) {
      throw new Error(`No panel account named "${username}".`)
    }
  }
  if (command === 'reset') {
    const password = generatePassword()
    await update('password_hash', await hashPassword(password))
    console.log(`New password for "${username}": ${password}`)
  } else if (command === 'disable' || command === 'enable') {
    await update('disabled', command === 'disable' ? 1 : 0)
    console.log(`${command === 'disable' ? 'Disabled' : 'Enabled'} "${username}".`)
  } else {
    throw new Error(`Unknown command "${command ?? ''}".`)
  }
}

try {
  await run()
} catch (error) {
  console.error(error.message)
  process.exitCode = 1
}

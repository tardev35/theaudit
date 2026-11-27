// Usage: npm run reset-password -w server -- <username> <new-password>
// Creates the user as admin if it does not exist.
import { db } from '../src/db.js';
import { hashPassword } from '../src/auth.js';

const [username, password] = process.argv.slice(2);
if (!username || !password || password.length < 8) {
  console.error('usage: npm run reset-password -w server -- <username> <new-password (>= 8 chars)>');
  process.exit(1);
}
const user = db.prepare('SELECT id FROM users WHERE username = ?').get(username);
if (user) {
  db.prepare('UPDATE users SET password_hash = ?, active = 1 WHERE id = ?').run(hashPassword(password), user.id);
  db.prepare('DELETE FROM sessions WHERE user_id = ?').run(user.id);
  console.log(`reset password for "${username}"`);
} else {
  db.prepare("INSERT INTO users (username, display_name, role, password_hash) VALUES (?, ?, 'admin', ?)").run(
    username, username, hashPassword(password),
  );
  console.log(`created admin "${username}"`);
}

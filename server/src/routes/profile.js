import { Router } from 'express';
import multer from 'multer';
import bcrypt from 'bcryptjs';
import { pool } from '../config/db.js';

const router = Router();
const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 2 * 1024 * 1024, files: 1 },
  fileFilter: (_req, file, cb) => {
    const allowed = ['image/jpeg', 'image/png', 'image/webp'];
    if (!allowed.includes(file.mimetype)) {
      return cb(new Error('Use a JPG, PNG, or WebP image.'));
    }
    cb(null, true);
  }
});

function hasValidImageSignature(buffer, mime) {
  if (mime === 'image/jpeg') return buffer.length > 3 && buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff;
  if (mime === 'image/png') return buffer.length > 8 && buffer.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]));
  if (mime === 'image/webp') return buffer.length > 12 && buffer.toString('ascii', 0, 4) === 'RIFF' && buffer.toString('ascii', 8, 12) === 'WEBP';
  return false;
}

async function ensureSettings(userId) {
  await pool.query(
    `INSERT INTO user_settings (user_id)
     VALUES ($1)
     ON CONFLICT (user_id) DO NOTHING`,
    [userId]
  );
}

router.get('/', async (req, res, next) => {
  try {
    await ensureSettings(req.user.id);
    const result = await pool.query(
      `SELECT u.id, u.name, u.email, u.google_id, u.google_photo_url,
              (u.avatar_data IS NOT NULL) AS has_custom_avatar,
              s.font_size, s.reading_theme, s.default_reading_mode
         FROM users u
         JOIN user_settings s ON s.user_id = u.id
        WHERE u.id = $1`,
      [req.user.id]
    );
    if (!result.rowCount) return res.status(404).json({ message: 'Account not found.' });
    const row = result.rows[0];
    res.json({
      user: {
        id: row.id,
        name: row.name,
        email: row.email,
        authProvider: row.google_id ? 'google' : 'password',
        avatarType: row.google_id ? 'google' : (row.has_custom_avatar ? 'custom' : 'default'),
        avatarUrl: row.google_id ? row.google_photo_url : (row.has_custom_avatar ? '/profile/avatar' : null)
      },
      preferences: {
        fontSize: row.font_size,
        readingTheme: row.reading_theme,
        defaultReadingMode: row.default_reading_mode
      }
    });
  } catch (error) { next(error); }
});

router.patch('/', async (req, res, next) => {
  try {
    const name = String(req.body.name ?? '').trim();
    const email = String(req.body.email ?? '').trim().toLowerCase();
    if (name.length < 2 || name.length > 80) {
      return res.status(400).json({ message: 'Name must be between 2 and 80 characters.' });
    }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length > 254) {
      return res.status(400).json({ message: 'Enter a valid email address.' });
    }

    const result = await pool.query(
      `UPDATE users SET name = $1, email = $2
        WHERE id = $3
        RETURNING id, name, email, google_id`,
      [name, email, req.user.id]
    );
    res.json({
      message: 'Profile updated.',
      user: {
        id: result.rows[0].id,
        name: result.rows[0].name,
        email: result.rows[0].email,
        authProvider: result.rows[0].google_id ? 'google' : 'password'
      }
    });
  } catch (error) {
    if (error.code === '23505') return res.status(409).json({ message: 'That email address is already in use.' });
    next(error);
  }
});

router.post('/avatar', upload.single('file'), async (req, res, next) => {
  try {
    if (!req.file) return res.status(400).json({ message: 'Choose an image first.' });
    if (!hasValidImageSignature(req.file.buffer, req.file.mimetype)) {
      return res.status(400).json({ message: 'The uploaded file does not match its image type.' });
    }

    const account = await pool.query('SELECT google_id FROM users WHERE id = $1', [req.user.id]);
    if (!account.rowCount) return res.status(404).json({ message: 'Account not found.' });
    if (account.rows[0].google_id) {
      return res.status(403).json({ message: 'Google accounts use their Google profile photo.' });
    }

    await pool.query(
      `UPDATE users SET avatar_data = $1, avatar_mime_type = $2 WHERE id = $3`,
      [req.file.buffer, req.file.mimetype, req.user.id]
    );
    res.json({ message: 'Profile photo updated.', avatarUrl: '/profile/avatar', avatarType: 'custom' });
  } catch (error) { next(error); }
});

router.get('/avatar', async (req, res, next) => {
  try {
    const result = await pool.query(
      `SELECT avatar_data, avatar_mime_type, google_id, google_photo_url
         FROM users WHERE id = $1`,
      [req.user.id]
    );
    if (!result.rowCount) return res.status(404).json({ message: 'Account not found.' });
    const row = result.rows[0];

    if (row.google_id && row.google_photo_url) {
      return res.redirect(302, row.google_photo_url);
    }
    if (!row.avatar_data) return res.status(404).json({ message: 'No custom profile photo is set.' });

    res.setHeader('Content-Type', row.avatar_mime_type || 'application/octet-stream');
    res.setHeader('Cache-Control', 'private, max-age=300');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.send(row.avatar_data);
  } catch (error) { next(error); }
});

router.delete('/avatar', async (req, res, next) => {
  try {
    const account = await pool.query('SELECT google_id FROM users WHERE id = $1', [req.user.id]);
    if (!account.rowCount) return res.status(404).json({ message: 'Account not found.' });
    if (account.rows[0].google_id) {
      return res.status(403).json({ message: 'Google accounts use their Google profile photo.' });
    }
    await pool.query(
      'UPDATE users SET avatar_data = NULL, avatar_mime_type = NULL WHERE id = $1',
      [req.user.id]
    );
    res.json({ message: 'Profile photo removed.' });
  } catch (error) { next(error); }
});

router.put('/preferences', async (req, res, next) => {
  try {
    const { fontSize, readingTheme, defaultReadingMode } = req.body;
    const allowedFontSizes = ['small', 'medium', 'large'];
    const allowedThemes = ['light', 'sepia', 'dark'];
    const allowedModes = ['scroll', 'paged'];

    if (!allowedFontSizes.includes(fontSize) || !allowedThemes.includes(readingTheme) || !allowedModes.includes(defaultReadingMode)) {
      return res.status(400).json({ message: 'One or more reading preference values are invalid.' });
    }

    const result = await pool.query(
      `INSERT INTO user_settings (user_id, font_size, reading_theme, default_reading_mode, updated_at)
       VALUES ($1, $2, $3, $4, NOW())
       ON CONFLICT (user_id) DO UPDATE SET
         font_size = EXCLUDED.font_size,
         reading_theme = EXCLUDED.reading_theme,
         default_reading_mode = EXCLUDED.default_reading_mode,
         updated_at = NOW()
       RETURNING font_size, reading_theme, default_reading_mode`,
      [req.user.id, fontSize, readingTheme, defaultReadingMode]
    );
    res.json({
      message: 'Reading preferences saved.',
      preferences: {
        fontSize: result.rows[0].font_size,
        readingTheme: result.rows[0].reading_theme,
        defaultReadingMode: result.rows[0].default_reading_mode
      }
    });
  } catch (error) { next(error); }
});

router.patch('/password', async (req, res, next) => {
  try {
    const currentPassword = String(req.body.currentPassword || '');
    const newPassword = String(req.body.newPassword || '');
    if (newPassword.length < 8 || newPassword.length > 128) {
      return res.status(400).json({ message: 'New password must be between 8 and 128 characters.' });
    }

    const result = await pool.query(
      'SELECT password_hash, google_id FROM users WHERE id = $1',
      [req.user.id]
    );
    if (!result.rowCount) return res.status(404).json({ message: 'Account not found.' });
    const account = result.rows[0];

    if (!account.password_hash) {
      return res.status(409).json({ message: 'This account uses Google sign-in and does not have a password to change.' });
    }
    if (!currentPassword || !(await bcrypt.compare(currentPassword, account.password_hash))) {
      return res.status(401).json({ message: 'Current password is incorrect.' });
    }

    const hash = await bcrypt.hash(newPassword, 12);
    await pool.query('UPDATE users SET password_hash = $1 WHERE id = $2', [hash, req.user.id]);
    res.json({ message: 'Password changed successfully.' });
  } catch (error) { next(error); }
});

export default router;

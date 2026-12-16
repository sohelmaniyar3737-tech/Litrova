import { Router } from 'express';
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import { pool } from '../config/db.js';
import { OAuth2Client } from 'google-auth-library';

const router = Router();
const googleClient = new OAuth2Client(process.env.GOOGLE_CLIENT_ID);

router.post('/signup', async (req, res, next) => {
  try {
    const name = String(req.body.name || '').trim();
    const email = String(req.body.email || '').trim().toLowerCase();
    const password = String(req.body.password || '');

    if (name.length < 2 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || password.length < 8) {
      return res.status(400).json({ message: 'Enter a name, valid email and password with at least 8 characters.' });
    }

    const hash = await bcrypt.hash(password, 12);
    const result = await pool.query(
      'INSERT INTO users(name, email, password_hash) VALUES($1, $2, $3) RETURNING id, name, email',
      [name, email, hash]
    );
    const user = result.rows[0];
    const token = jwt.sign({ id: user.id, email: user.email }, process.env.JWT_SECRET, { expiresIn: '7d' });
    res.status(201).json({ token, user: { ...user, authProvider: 'password' } });
  } catch (error) {
    if (error.code === '23505') return res.status(409).json({ message: 'An account with this email already exists.' });
    next(error);
  }
});

router.post('/login', async (req, res, next) => {
  try {
    const email = String(req.body.email || '').trim().toLowerCase();
    const password = String(req.body.password || '');
    const result = await pool.query(
      'SELECT id, name, email, password_hash, google_id FROM users WHERE email = $1',
      [email]
    );
    const user = result.rows[0];
    if (!user || !user.password_hash || !(await bcrypt.compare(password, user.password_hash))) {
      return res.status(401).json({ message: 'Email or password is incorrect.' });
    }
    const token = jwt.sign({ id: user.id, email: user.email }, process.env.JWT_SECRET, { expiresIn: '7d' });
    res.json({
      token,
      user: { id: user.id, name: user.name, email: user.email, authProvider: user.google_id ? 'google' : 'password' }
    });
  } catch (error) { next(error); }
});

router.post('/google', async (req, res, next) => {
  try {
    const { credential } = req.body;
    if (!credential) return res.status(400).json({ message: 'Google credential is required.' });
    if (!process.env.GOOGLE_CLIENT_ID) return res.status(500).json({ message: 'Google authentication is not configured.' });

    const ticket = await googleClient.verifyIdToken({
      idToken: credential,
      audience: process.env.GOOGLE_CLIENT_ID
    });
    const payload = ticket.getPayload();

    if (
      !payload ||
      payload.email_verified !== true ||
      !['https://accounts.google.com', 'accounts.google.com'].includes(payload.iss) ||
      !payload.sub ||
      !payload.email
    ) {
      return res.status(401).json({ message: 'Google account verification failed.' });
    }

    const googleId = payload.sub;
    const email = payload.email.toLowerCase();
    const name = payload.name || email.split('@')[0];
    const googlePhotoUrl = typeof payload.picture === 'string' ? payload.picture : null;

    let user;
    const linkedAccount = await pool.query(
      'SELECT id, name, email FROM users WHERE google_id = $1',
      [googleId]
    );

    if (linkedAccount.rows.length) {
      const updated = await pool.query(
        `UPDATE users
            SET google_photo_url = COALESCE($1, google_photo_url)
          WHERE id = $2
          RETURNING id, name, email`,
        [googlePhotoUrl, linkedAccount.rows[0].id]
      );
      user = updated.rows[0];
    } else {
      const existingAccount = await pool.query('SELECT id FROM users WHERE email = $1', [email]);
      if (existingAccount.rows.length) {
        return res.status(409).json({
          message: 'An account with this email already exists. Sign in with your password first.'
        });
      }

      const result = await pool.query(
        `INSERT INTO users (name, email, password_hash, google_id, google_photo_url)
         VALUES ($1, $2, NULL, $3, $4)
         RETURNING id, name, email`,
        [name, email, googleId, googlePhotoUrl]
      );
      user = result.rows[0];
    }

    const token = jwt.sign(
      { id: user.id, email: user.email },
      process.env.JWT_SECRET,
      { expiresIn: '7d' }
    );
    res.json({ token, user: { ...user, authProvider: 'google', googlePhotoUrl } });
  } catch (error) {
    if (error.code === '23505') {
      return res.status(409).json({ message: 'This Google account is already linked to another user.' });
    }
    next(error);
  }
});

export default router;

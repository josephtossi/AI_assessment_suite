const express = require('express');
const cors = require('cors');
const crypto = require('crypto');
const path = require('path');
const fs = require('fs');
const db = require('./db');

const app = express();
const PORT = process.env.PORT || 5000;
const TOKEN_SECRET = process.env.TOKEN_SECRET || 'mini-library-dev-secret-change-me';

app.use(cors());
app.use(express.json());

const BOOK_STATUSES = new Set(['available', 'borrowed']);
const MEDIA_STATUSES = new Set(['owned', 'wishlist', 'currently_using', 'completed']);
const MEDIA_VISIBILITY = new Set(['private', 'shared', 'public']);
const MEDIA_TYPES = new Set(['movie', 'music', 'game']);

function hashPassword(password) {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, salt, 64).toString('hex');
  return `${salt}:${derived}`;
}

function verifyPassword(password, stored) {
  const [salt, hash] = (stored || '').split(':');
  if (!salt || !hash) return false;
  if (!/^[a-f0-9]+$/i.test(hash)) return false;
  const derived = crypto.scryptSync(password, salt, 64).toString('hex');
  const originalBuffer = Buffer.from(hash, 'hex');
  const derivedBuffer = Buffer.from(derived, 'hex');
  if (originalBuffer.length !== derivedBuffer.length) return false;
  return crypto.timingSafeEqual(originalBuffer, derivedBuffer);
}

function toBase64Url(text) {
  return Buffer.from(text, 'utf8').toString('base64url');
}

function fromBase64Url(text) {
  return Buffer.from(text, 'base64url').toString('utf8');
}

function signToken(user) {
  const payload = {
    id: user.id,
    role: user.role,
    email: user.email,
    name: user.name,
    exp: Date.now() + 1000 * 60 * 60 * 24 * 7
  };
  const encoded = toBase64Url(JSON.stringify(payload));
  const signature = crypto.createHmac('sha256', TOKEN_SECRET).update(encoded).digest('base64url');
  return `${encoded}.${signature}`;
}

function verifyToken(token) {
  if (!token || !token.includes('.')) return null;
  const [encoded, signature] = token.split('.');
  const expected = crypto.createHmac('sha256', TOKEN_SECRET).update(encoded).digest('base64url');
  if (signature !== expected) return null;

  try {
    const payload = JSON.parse(fromBase64Url(encoded));
    if (!payload?.exp || Date.now() > payload.exp) return null;
    return payload;
  } catch {
    return null;
  }
}

function auth(req, res, next) {
  const authHeader = req.headers.authorization || '';
  const token = authHeader.startsWith('Bearer ') ? authHeader.slice(7) : '';
  const payload = verifyToken(token);
  if (!payload) return res.status(401).json({ error: 'Unauthorized' });
  req.user = payload;
  next();
}

function isAdmin(req) {
  return req.user?.role === 'admin';
}

function normalizeText(value) {
  return (value || '').toString().trim();
}

function firstUserIsAdmin(callback) {
  db.get("SELECT COUNT(*) AS count FROM users WHERE provider != 'legacy'", [], (err, row) => {
    if (err) return callback(err);
    callback(null, row.count === 0);
  });
}

app.get('/health', (_req, res) => {
  res.json({ ok: true, service: 'mini-library-api' });
});

app.post('/auth/register', (req, res) => {
  const name = normalizeText(req.body.name);
  const email = normalizeText(req.body.email).toLowerCase();
  const password = normalizeText(req.body.password);

  if (!name || !email || !password) {
    return res.status(400).json({ error: 'name, email, and password are required' });
  }

  if (password.length < 6) {
    return res.status(400).json({ error: 'password must be at least 6 characters' });
  }

  firstUserIsAdmin((countErr, isFirstUser) => {
    if (countErr) return res.status(500).json({ error: countErr.message });

    const role = isFirstUser ? 'admin' : 'member';
    const passwordHash = hashPassword(password);

    db.run(
      'INSERT INTO users (name, email, password_hash, role) VALUES (?, ?, ?, ?)',
      [name, email, passwordHash, role],
      function insertUser(insertErr) {
        if (insertErr) {
          const message = insertErr.message.includes('UNIQUE') ? 'email already exists' : insertErr.message;
          return res.status(400).json({ error: message });
        }

        const user = { id: this.lastID, name, email, role };
        const token = signToken(user);
        res.json({ token, user });
      }
    );
  });
});

app.post('/auth/login', (req, res) => {
  const email = normalizeText(req.body.email).toLowerCase();
  const password = normalizeText(req.body.password);

  if (!email || !password) {
    return res.status(400).json({ error: 'email and password are required' });
  }

  db.get('SELECT * FROM users WHERE email = ?', [email], (err, row) => {
    if (err) return res.status(500).json({ error: err.message });
    if (!row || !verifyPassword(password, row.password_hash)) {
      return res.status(401).json({ error: 'invalid credentials' });
    }

    const user = { id: row.id, name: row.name, email: row.email, role: row.role };
    const token = signToken(user);
    res.json({ token, user });
  });
});

app.post('/auth/sso', (req, res) => {
  const email = normalizeText(req.body.email).toLowerCase();
  const name = normalizeText(req.body.name) || email.split('@')[0] || 'sso-user';
  const provider = normalizeText(req.body.provider) || 'aspire-sso';

  if (!email) return res.status(400).json({ error: 'email is required for SSO' });

  db.get('SELECT * FROM users WHERE email = ?', [email], (findErr, existing) => {
    if (findErr) return res.status(500).json({ error: findErr.message });

    if (existing) {
      db.run('UPDATE users SET provider = ?, name = ? WHERE id = ?', [provider, name, existing.id], (updateErr) => {
        if (updateErr) return res.status(500).json({ error: updateErr.message });
        const user = { id: existing.id, name, email, role: existing.role };
        const token = signToken(user);
        return res.json({ token, user });
      });
      return;
    }

    firstUserIsAdmin((countErr, isFirstUser) => {
      if (countErr) return res.status(500).json({ error: countErr.message });

      const role = isFirstUser ? 'admin' : 'member';
      const generatedPassword = hashPassword(crypto.randomBytes(10).toString('hex'));
      db.run(
        'INSERT INTO users (name, email, password_hash, role, provider) VALUES (?, ?, ?, ?, ?)',
        [name, email, generatedPassword, role, provider],
        function insertUser(insertErr) {
          if (insertErr) return res.status(500).json({ error: insertErr.message });
          const user = { id: this.lastID, name, email, role };
          const token = signToken(user);
          return res.json({ token, user });
        }
      );
    });
  });
});

app.get('/auth/me', auth, (req, res) => {
  db.get('SELECT id, name, email, role, provider, created_at FROM users WHERE id = ?', [req.user.id], (err, row) => {
    if (err) return res.status(500).json({ error: err.message });
    if (!row) return res.status(404).json({ error: 'user not found' });
    res.json(row);
  });
});

app.get('/books', auth, (req, res) => {
  const query = `%${normalizeText(req.query.q).toLowerCase()}%`;
  const status = normalizeText(req.query.status).toLowerCase();
  const where = [];
  const params = [];

  if (!isAdmin(req)) {
    where.push('b.user_id = ?');
    params.push(req.user.id);
  }

  if (query !== '%%') {
    where.push('(LOWER(b.title) LIKE ? OR LOWER(b.author) LIKE ? OR LOWER(IFNULL(b.genre, \"\")) LIKE ? OR LOWER(IFNULL(b.isbn, \"\")) LIKE ?)');
    params.push(query, query, query, query);
  }

  if (status && BOOK_STATUSES.has(status)) {
    where.push('b.status = ?');
    params.push(status);
  }

  const sql = `
    SELECT b.*, u.name AS owner_name, u.email AS owner_email
    FROM books b
    JOIN users u ON u.id = b.user_id
    ${where.length ? `WHERE ${where.join(' AND ')}` : ''}
    ORDER BY b.updated_at DESC
  `;

  db.all(sql, params, (err, rows) => {
    if (err) return res.status(500).json({ error: err.message });
    res.json(rows);
  });
});

app.post('/books', auth, (req, res) => {
  const title = normalizeText(req.body.title);
  const author = normalizeText(req.body.author);
  const genre = normalizeText(req.body.genre);
  const year = req.body.year ? Number(req.body.year) : null;
  const isbn = normalizeText(req.body.isbn);
  const description = normalizeText(req.body.description);

  if (!title || !author) return res.status(400).json({ error: 'title and author are required' });

  db.run(
    `INSERT INTO books (user_id, title, author, genre, year, isbn, description, status)
     VALUES (?, ?, ?, ?, ?, ?, ?, 'available')`,
    [req.user.id, title, author, genre || null, Number.isFinite(year) ? year : null, isbn || null, description || null],
    function insertBook(err) {
      if (err) return res.status(500).json({ error: err.message });
      res.json({ id: this.lastID, title, author, genre, year, isbn, description, status: 'available' });
    }
  );
});

app.put('/books/:id', auth, (req, res) => {
  const id = Number(req.params.id);
  const title = normalizeText(req.body.title);
  const author = normalizeText(req.body.author);
  const genre = normalizeText(req.body.genre);
  const year = req.body.year ? Number(req.body.year) : null;
  const isbn = normalizeText(req.body.isbn);
  const description = normalizeText(req.body.description);
  const status = normalizeText(req.body.status).toLowerCase();

  if (!title || !author) return res.status(400).json({ error: 'title and author are required' });
  if (status && !BOOK_STATUSES.has(status)) return res.status(400).json({ error: 'invalid status' });

  db.get('SELECT * FROM books WHERE id = ?', [id], (findErr, current) => {
    if (findErr) return res.status(500).json({ error: findErr.message });
    if (!current) return res.status(404).json({ error: 'book not found' });
    if (!isAdmin(req) && current.user_id !== req.user.id) return res.status(403).json({ error: 'forbidden' });

    db.run(
      `UPDATE books
       SET title = ?, author = ?, genre = ?, year = ?, isbn = ?, description = ?, status = ?, updated_at = CURRENT_TIMESTAMP
       WHERE id = ?`,
      [
        title,
        author,
        genre || null,
        Number.isFinite(year) ? year : null,
        isbn || null,
        description || null,
        status || current.status,
        id
      ],
      (updateErr) => {
        if (updateErr) return res.status(500).json({ error: updateErr.message });
        res.json({ message: 'updated' });
      }
    );
  });
});

app.patch('/books/:id/status', auth, (req, res) => {
  const id = Number(req.params.id);
  const status = normalizeText(req.body.status).toLowerCase();
  if (!BOOK_STATUSES.has(status)) return res.status(400).json({ error: 'invalid status' });

  db.get('SELECT * FROM books WHERE id = ?', [id], (findErr, current) => {
    if (findErr) return res.status(500).json({ error: findErr.message });
    if (!current) return res.status(404).json({ error: 'book not found' });
    if (!isAdmin(req) && current.user_id !== req.user.id) return res.status(403).json({ error: 'forbidden' });

    db.run(
      'UPDATE books SET status = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?',
      [status, id],
      (updateErr) => {
        if (updateErr) return res.status(500).json({ error: updateErr.message });
        res.json({ message: 'status updated' });
      }
    );
  });
});

app.delete('/books/:id', auth, (req, res) => {
  const id = Number(req.params.id);

  db.get('SELECT * FROM books WHERE id = ?', [id], (findErr, current) => {
    if (findErr) return res.status(500).json({ error: findErr.message });
    if (!current) return res.status(404).json({ error: 'book not found' });
    if (!isAdmin(req) && current.user_id !== req.user.id) return res.status(403).json({ error: 'forbidden' });

    db.run('DELETE FROM books WHERE id = ?', [id], (deleteErr) => {
      if (deleteErr) return res.status(500).json({ error: deleteErr.message });
      res.json({ message: 'deleted' });
    });
  });
});

app.get('/books/:id/recommendations', auth, (req, res) => {
  const id = Number(req.params.id);

  db.get('SELECT * FROM books WHERE id = ?', [id], (findErr, book) => {
    if (findErr) return res.status(500).json({ error: findErr.message });
    if (!book) return res.status(404).json({ error: 'book not found' });
    if (!isAdmin(req) && book.user_id !== req.user.id) return res.status(403).json({ error: 'forbidden' });

    db.all(
      `SELECT id, title, author, genre, status
       FROM books
       WHERE id != ? AND (
         LOWER(author) = LOWER(?) OR
         (genre IS NOT NULL AND genre != '' AND LOWER(genre) = LOWER(?))
       )
       ORDER BY updated_at DESC
       LIMIT 5`,
      [id, book.author, book.genre || ''],
      (listErr, rows) => {
        if (listErr) return res.status(500).json({ error: listErr.message });

        const reasoning = rows.length
          ? 'Matched by same author or genre from your catalog.'
          : 'No close local match found. Add similar books for better AI suggestions.';

        res.json({ reasoning, suggestions: rows });
      }
    );
  });
});

app.get('/media', auth, (req, res) => {
  const query = `%${normalizeText(req.query.q).toLowerCase()}%`;
  const status = normalizeText(req.query.status).toLowerCase();

  const where = [];
  const params = [];

  if (!isAdmin(req)) {
    where.push('m.user_id = ?');
    params.push(req.user.id);
  }

  if (query !== '%%') {
    where.push('(LOWER(m.title) LIKE ? OR LOWER(m.creator) LIKE ? OR LOWER(IFNULL(m.genre, \"\")) LIKE ?)');
    params.push(query, query, query);
  }

  if (status && MEDIA_STATUSES.has(status)) {
    where.push('m.status = ?');
    params.push(status);
  }

  const sql = `
    SELECT m.*, u.name AS owner_name, u.email AS owner_email
    FROM media_items m
    JOIN users u ON u.id = m.user_id
    ${where.length ? `WHERE ${where.join(' AND ')}` : ''}
    ORDER BY m.updated_at DESC
  `;

  db.all(sql, params, (err, rows) => {
    if (err) return res.status(500).json({ error: err.message });
    res.json(rows);
  });
});

app.post('/media', auth, (req, res) => {
  const type = normalizeText(req.body.type).toLowerCase();
  const title = normalizeText(req.body.title);
  const creator = normalizeText(req.body.creator);
  const releaseDate = normalizeText(req.body.release_date);
  const genre = normalizeText(req.body.genre);
  const status = normalizeText(req.body.status).toLowerCase() || 'wishlist';
  const visibility = normalizeText(req.body.visibility).toLowerCase() || 'private';
  const notes = normalizeText(req.body.notes);
  const rating = req.body.rating ? Number(req.body.rating) : null;

  if (!MEDIA_TYPES.has(type)) return res.status(400).json({ error: 'invalid media type' });
  if (!title || !creator) return res.status(400).json({ error: 'title and creator are required' });
  if (!MEDIA_STATUSES.has(status)) return res.status(400).json({ error: 'invalid media status' });
  if (!MEDIA_VISIBILITY.has(visibility)) return res.status(400).json({ error: 'invalid visibility' });

  db.run(
    `INSERT INTO media_items (
      user_id, type, title, creator, release_date, genre, status, rating, visibility, notes
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      req.user.id,
      type,
      title,
      creator,
      releaseDate || null,
      genre || null,
      status,
      Number.isFinite(rating) ? Math.max(1, Math.min(5, rating)) : null,
      visibility,
      notes || null
    ],
    function insertMedia(err) {
      if (err) return res.status(500).json({ error: err.message });
      res.json({ id: this.lastID, type, title, creator, status, visibility });
    }
  );
});

app.put('/media/:id', auth, (req, res) => {
  const id = Number(req.params.id);
  const type = normalizeText(req.body.type).toLowerCase();
  const title = normalizeText(req.body.title);
  const creator = normalizeText(req.body.creator);
  const releaseDate = normalizeText(req.body.release_date);
  const genre = normalizeText(req.body.genre);
  const status = normalizeText(req.body.status).toLowerCase();
  const visibility = normalizeText(req.body.visibility).toLowerCase();
  const notes = normalizeText(req.body.notes);
  const rating = req.body.rating ? Number(req.body.rating) : null;

  if (!MEDIA_TYPES.has(type)) return res.status(400).json({ error: 'invalid media type' });
  if (!title || !creator) return res.status(400).json({ error: 'title and creator are required' });
  if (!MEDIA_STATUSES.has(status)) return res.status(400).json({ error: 'invalid media status' });
  if (!MEDIA_VISIBILITY.has(visibility)) return res.status(400).json({ error: 'invalid visibility' });

  db.get('SELECT * FROM media_items WHERE id = ?', [id], (findErr, current) => {
    if (findErr) return res.status(500).json({ error: findErr.message });
    if (!current) return res.status(404).json({ error: 'media item not found' });
    if (!isAdmin(req) && current.user_id !== req.user.id) return res.status(403).json({ error: 'forbidden' });

    db.run(
      `UPDATE media_items
       SET type = ?, title = ?, creator = ?, release_date = ?, genre = ?, status = ?, rating = ?, visibility = ?, notes = ?, updated_at = CURRENT_TIMESTAMP
       WHERE id = ?`,
      [
        type,
        title,
        creator,
        releaseDate || null,
        genre || null,
        status,
        Number.isFinite(rating) ? Math.max(1, Math.min(5, rating)) : null,
        visibility,
        notes || null,
        id
      ],
      (updateErr) => {
        if (updateErr) return res.status(500).json({ error: updateErr.message });
        res.json({ message: 'updated' });
      }
    );
  });
});

app.patch('/media/:id/status', auth, (req, res) => {
  const id = Number(req.params.id);
  const status = normalizeText(req.body.status).toLowerCase();
  if (!MEDIA_STATUSES.has(status)) return res.status(400).json({ error: 'invalid media status' });

  db.get('SELECT * FROM media_items WHERE id = ?', [id], (findErr, current) => {
    if (findErr) return res.status(500).json({ error: findErr.message });
    if (!current) return res.status(404).json({ error: 'media item not found' });
    if (!isAdmin(req) && current.user_id !== req.user.id) return res.status(403).json({ error: 'forbidden' });

    db.run(
      'UPDATE media_items SET status = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?',
      [status, id],
      (updateErr) => {
        if (updateErr) return res.status(500).json({ error: updateErr.message });
        res.json({ message: 'status updated' });
      }
    );
  });
});

app.delete('/media/:id', auth, (req, res) => {
  const id = Number(req.params.id);

  db.get('SELECT * FROM media_items WHERE id = ?', [id], (findErr, current) => {
    if (findErr) return res.status(500).json({ error: findErr.message });
    if (!current) return res.status(404).json({ error: 'media item not found' });
    if (!isAdmin(req) && current.user_id !== req.user.id) return res.status(403).json({ error: 'forbidden' });

    db.run('DELETE FROM media_items WHERE id = ?', [id], (deleteErr) => {
      if (deleteErr) return res.status(500).json({ error: deleteErr.message });
      res.json({ message: 'deleted' });
    });
  });
});

app.get('/media/shared-with-me', auth, (req, res) => {
  db.all(
    `SELECT m.*, u.name AS owner_name, u.email AS owner_email
     FROM media_items m
     JOIN media_shares s ON s.owner_id = m.user_id
     JOIN users u ON u.id = m.user_id
     WHERE s.viewer_id = ? AND (m.visibility = 'shared' OR m.visibility = 'public')
     ORDER BY m.updated_at DESC`,
    [req.user.id],
    (err, rows) => {
      if (err) return res.status(500).json({ error: err.message });
      res.json(rows);
    }
  );
});

app.get('/media/shares', auth, (req, res) => {
  db.all(
    `SELECT u.id, u.name, u.email, s.created_at
     FROM media_shares s
     JOIN users u ON u.id = s.viewer_id
     WHERE s.owner_id = ?
     ORDER BY s.created_at DESC`,
    [req.user.id],
    (err, rows) => {
      if (err) return res.status(500).json({ error: err.message });
      res.json(rows);
    }
  );
});

app.post('/media/shares', auth, (req, res) => {
  const viewerEmail = normalizeText(req.body.viewerEmail).toLowerCase();
  if (!viewerEmail) return res.status(400).json({ error: 'viewerEmail is required' });

  db.get('SELECT id, email, name FROM users WHERE email = ?', [viewerEmail], (findErr, user) => {
    if (findErr) return res.status(500).json({ error: findErr.message });
    if (!user) return res.status(404).json({ error: 'user not found' });
    if (user.id === req.user.id) return res.status(400).json({ error: 'cannot share with yourself' });

    db.run(
      'INSERT OR IGNORE INTO media_shares (owner_id, viewer_id) VALUES (?, ?)',
      [req.user.id, user.id],
      (insertErr) => {
        if (insertErr) return res.status(500).json({ error: insertErr.message });
        res.json({ message: 'shared', viewer: user });
      }
    );
  });
});

app.delete('/media/shares/:viewerId', auth, (req, res) => {
  const viewerId = Number(req.params.viewerId);
  db.run('DELETE FROM media_shares WHERE owner_id = ? AND viewer_id = ?', [req.user.id, viewerId], (err) => {
    if (err) return res.status(500).json({ error: err.message });
    res.json({ message: 'share removed' });
  });
});

app.get('/media/ai/insights', auth, (req, res) => {
  const ownerId = isAdmin(req) ? Number(req.query.userId || req.user.id) : req.user.id;

  db.all(
    `SELECT status, genre, type FROM media_items WHERE user_id = ?`,
    [ownerId],
    (err, rows) => {
      if (err) return res.status(500).json({ error: err.message });

      const counts = rows.reduce(
        (acc, row) => {
          acc.status[row.status] = (acc.status[row.status] || 0) + 1;
          if (row.genre) acc.genre[row.genre] = (acc.genre[row.genre] || 0) + 1;
          acc.type[row.type] = (acc.type[row.type] || 0) + 1;
          return acc;
        },
        { status: {}, genre: {}, type: {} }
      );

      const favoriteGenre = Object.entries(counts.genre).sort((a, b) => b[1] - a[1])[0]?.[0];
      const wishlist = counts.status.wishlist || 0;
      const completed = counts.status.completed || 0;

      const suggestions = [];
      if (wishlist > completed) {
        suggestions.push('Your wishlist is growing faster than completion. Focus on 1-2 quick wins this week.');
      }
      if (favoriteGenre) {
        suggestions.push(`You engage most with ${favoriteGenre}. Consider prioritizing similar picks.`);
      }
      if (!suggestions.length) {
        suggestions.push('Your collection is balanced. Keep rating items to improve recommendations.');
      }

      res.json({ counts, suggestions });
    }
  );
});

const clientDistPath = path.resolve(__dirname, '../client/dist');
const hasClientBuild = fs.existsSync(path.join(clientDistPath, 'index.html'));

if (hasClientBuild) {
  app.use(express.static(clientDistPath));

  app.get('*', (req, res, next) => {
    if (
      req.path.startsWith('/auth') ||
      req.path.startsWith('/books') ||
      req.path.startsWith('/media') ||
      req.path.startsWith('/health')
    ) {
      return next();
    }
    return res.sendFile(path.join(clientDistPath, 'index.html'));
  });
}

app.listen(PORT, () => {
  console.log(`Server running on port ${PORT}`);
});

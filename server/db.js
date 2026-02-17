const sqlite3 = require("sqlite3").verbose();

const db = new sqlite3.Database("./library.db");

function ensureBooksSchema() {
  db.all("PRAGMA table_info(books)", (err, columns = []) => {
    if (err) {
      console.error("books schema inspection failed:", err.message);
      return;
    }

    if (!columns.length) return;

    const names = new Set(columns.map((c) => c.name));
    const hasRequired =
      names.has("user_id") &&
      names.has("year") &&
      names.has("isbn") &&
      names.has("description") &&
      names.has("created_at") &&
      names.has("updated_at");

    if (hasRequired) return;

    db.serialize(() => {
      db.run("ALTER TABLE books RENAME TO books_legacy_backup", (renameErr) => {
        if (renameErr) {
          console.error("books migration rename failed:", renameErr.message);
        }
      });

      db.run(`CREATE TABLE IF NOT EXISTS books (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        user_id INTEGER NOT NULL,
        title TEXT NOT NULL,
        author TEXT NOT NULL,
        genre TEXT,
        year INTEGER,
        isbn TEXT,
        description TEXT,
        status TEXT NOT NULL DEFAULT 'available',
        created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
        updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
        FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
      )`);

      db.run(
        `INSERT INTO books (id, user_id, title, author, genre, status, created_at, updated_at)
         SELECT id, 1, title, author, genre, COALESCE(status, 'available'), CURRENT_TIMESTAMP, CURRENT_TIMESTAMP
         FROM books_legacy_backup`,
        (copyErr) => {
          if (copyErr) {
            console.error("books migration copy failed:", copyErr.message);
          }
        }
      );

      db.run("DROP TABLE IF EXISTS books_legacy_backup", (dropErr) => {
        if (dropErr) {
          console.error("books migration cleanup failed:", dropErr.message);
        }
      });
    });
  });
}

db.serialize(() => {
  db.run("PRAGMA foreign_keys = ON");

  db.run(`CREATE TABLE IF NOT EXISTS users (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL,
    email TEXT NOT NULL UNIQUE,
    password_hash TEXT NOT NULL,
    role TEXT NOT NULL DEFAULT 'member',
    provider TEXT NOT NULL DEFAULT 'local',
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
  )`);

  db.run(`CREATE TABLE IF NOT EXISTS books (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER NOT NULL,
    title TEXT NOT NULL,
    author TEXT NOT NULL,
    genre TEXT,
    year INTEGER,
    isbn TEXT,
    description TEXT,
    status TEXT NOT NULL DEFAULT 'available',
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
  )`);

  db.run(`CREATE TABLE IF NOT EXISTS media_items (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER NOT NULL,
    type TEXT NOT NULL,
    title TEXT NOT NULL,
    creator TEXT NOT NULL,
    release_date TEXT,
    genre TEXT,
    status TEXT NOT NULL DEFAULT 'wishlist',
    rating INTEGER,
    visibility TEXT NOT NULL DEFAULT 'private',
    notes TEXT,
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
  )`);

  db.run(`CREATE TABLE IF NOT EXISTS media_shares (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    owner_id INTEGER NOT NULL,
    viewer_id INTEGER NOT NULL,
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    UNIQUE(owner_id, viewer_id),
    FOREIGN KEY (owner_id) REFERENCES users(id) ON DELETE CASCADE,
    FOREIGN KEY (viewer_id) REFERENCES users(id) ON DELETE CASCADE
  )`);

  db.run(
    `INSERT OR IGNORE INTO users (id, name, email, password_hash, role, provider)
     VALUES (1, 'Legacy Admin', 'admin@local.test', 'legacy-placeholder', 'admin', 'legacy')`
  );
});

ensureBooksSchema();

module.exports = db;

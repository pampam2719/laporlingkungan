import fs from 'node:fs';
import { db } from './db.js';

// Penjelajah database read-only untuk halaman admin "Database".
// Hanya membaca: tidak ada INSERT, UPDATE, atau DELETE.

const MASKED_COLUMNS = new Set(['password_hash', 'password', 'pin', 'pin_hash', 'otp_hash']);
const MAX_LIMIT = 100;
const MAX_TABLES = 200;

function quote(name) {
  return `"${String(name).replace(/"/g, '""')}"`;
}

function tableNames() {
  return db
    .prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' ORDER BY name")
    .all()
    .map((row) => row.name);
}

function columnsOf(name) {
  return db
    .prepare(`PRAGMA table_info(${quote(name)})`)
    .all()
    .map((column) => ({
      name: column.name,
      type: column.type || '',
      notNull: Boolean(column.notnull),
      primaryKey: Boolean(column.pk),
      defaultValue: column.dflt_value,
    }));
}

function countOf(name) {
  try {
    return db.prepare(`SELECT COUNT(*) AS total FROM ${quote(name)}`).get().total;
  } catch {
    return 0;
  }
}

function fileSizeOf(file) {
  try {
    return fs.statSync(file).size;
  } catch {
    return 0;
  }
}

export function buildSchema({ role, dbFile }) {
  const names = tableNames().slice(0, MAX_TABLES);
  return {
    role,
    dbFile,
    fileSize: fileSizeOf(dbFile),
    generatedAt: new Date().toISOString(),
    tables: names.map((name) => ({
      name,
      rows: countOf(name),
      columns: columnsOf(name),
    })),
  };
}

export function readRows(table, { limit, offset } = {}) {
  const names = tableNames();
  if (!names.includes(String(table))) {
    const error = new Error('Tabel tidak ditemukan.');
    error.status = 404;
    throw error;
  }
  const safeLimit = Math.min(Math.max(Number(limit) || 25, 1), MAX_LIMIT);
  const safeOffset = Math.max(Number(offset) || 0, 0);
  const rows = db
    .prepare(`SELECT * FROM ${quote(table)} LIMIT ? OFFSET ?`)
    .all(safeLimit, safeOffset)
    .map((row) => {
      const clean = {};
      for (const [key, value] of Object.entries(row)) {
        clean[key] = MASKED_COLUMNS.has(key) && value ? '••••••' : value;
      }
      return clean;
    });
  return {
    table: String(table),
    columns: columnsOf(table),
    rows,
    total: countOf(table),
    limit: safeLimit,
    offset: safeOffset,
  };
}

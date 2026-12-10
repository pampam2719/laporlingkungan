import { useCallback, useEffect, useMemo, useState } from 'react';
import { api } from '@shared/api.js';
import { Alert, LoadingCard, Spinner } from '@shared/components/ui.jsx';
import { Refresh, Search, ShieldCheck } from '@shared/components/icons.jsx';

const REGION = {
  petugas: 'Sydney, Australia · syd',
  warga: 'Singapura · sin',
};

const PAGE_SIZE = 25;

function formatBytes(bytes) {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B';
  const units = ['B', 'KB', 'MB', 'GB'];
  let value = bytes;
  let index = 0;
  while (value >= 1024 && index < units.length - 1) {
    value /= 1024;
    index += 1;
  }
  return `${value.toFixed(index === 0 ? 0 : 1)} ${units[index]}`;
}

function Cell({ value }) {
  if (value === null || value === undefined) return <span className="dbv-null">NULL</span>;
  if (typeof value === 'boolean') return <span>{value ? 'true' : 'false'}</span>;
  const text = typeof value === 'object' ? JSON.stringify(value) : String(value);
  const short = text.length > 80 ? `${text.slice(0, 80)}…` : text;
  return <span title={text.length > 80 ? text : undefined}>{short || <span className="dbv-null">kosong</span>}</span>;
}

export default function DatabaseViewer() {
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [active, setActive] = useState('own');
  const [query, setQuery] = useState('');
  const [table, setTable] = useState('');
  const [rows, setRows] = useState(null);
  const [rowsLoading, setRowsLoading] = useState(false);
  const [rowsError, setRowsError] = useState('');
  const [offset, setOffset] = useState(0);

  const load = useCallback(async (showSpinner = false) => {
    if (showSpinner) setLoading(true);
    try {
      const response = await api.adminDatabase();
      setData(response);
      setError('');
      return response;
    } catch (err) {
      setError(err.message);
      return null;
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    load(true);
  }, [load]);

  const source = active === 'peer' ? data?.peer : data?.own;
  const tables = source?.tables || [];

  const filtered = useMemo(() => {
    const term = query.trim().toLowerCase();
    if (!term) return tables;
    return tables.filter((item) => item.name.toLowerCase().includes(term));
  }, [tables, query]);

  const current = tables.find((item) => item.name === table) || null;

  const loadRows = useCallback(
    async (name, nextOffset = 0) => {
      if (!name) return;
      setRowsLoading(true);
      setRowsError('');
      try {
        const response = await api.adminDatabaseRows(name, {
          limit: PAGE_SIZE,
          offset: nextOffset,
          peer: active === 'peer' ? 1 : undefined,
        });
        setRows(response);
        setOffset(nextOffset);
      } catch (err) {
        setRowsError(err.message);
        setRows(null);
      } finally {
        setRowsLoading(false);
      }
    },
    [active]
  );

  // Saat pindah database, pilih tabel pertama yang ada.
  useEffect(() => {
    setRows(null);
    setRowsError('');
    setOffset(0);
    const first = (active === 'peer' ? data?.peer?.tables : data?.own?.tables) || [];
    const next = first.some((item) => item.name === table) ? table : first[0]?.name || '';
    setTable(next);
  }, [active, data]); // sengaja tidak memakai `table` agar tidak reset saat memilih tabel

  useEffect(() => {
    if (!table) return;
    loadRows(table, 0);
  }, [table, loadRows]);

  function pick(name) {
    setTable(name);
  }

  const columns = rows?.columns?.length ? rows.columns.map((column) => column.name) : current?.columns?.map((column) => column.name) || [];
  const total = rows?.total ?? current?.rows ?? 0;
  const canPrev = offset > 0;
  const canNext = offset + (rows?.rows?.length || 0) < total;

  return (
    <div className="dashboard dbv">
      <style>{`
        .dbv-tabs { display: flex; gap: 8px; flex-wrap: wrap; }
        .dbv-tab { border: 1px solid #d7ddd4; background: #fff; border-radius: 10px; padding: 10px 16px; cursor: pointer; font: inherit; color: var(--ink-2); }
        .dbv-tab.is-active { background: var(--ink); color: #fff; border-color: var(--ink); }
        .dbv-tab small { display: block; font-size: 11px; opacity: .75; }
        .dbv-grid { display: grid; grid-template-columns: 280px minmax(0, 1fr); gap: 16px; align-items: start; }
        @media (max-width: 900px) { .dbv-grid { grid-template-columns: 1fr; } }
        .dbv-panel { background: #fff; border: 1px solid #e2e7de; border-radius: 14px; overflow: hidden; }
        .dbv-panel-head { padding: 14px 16px; border-bottom: 1px solid #eef1ec; display: flex; justify-content: space-between; gap: 12px; align-items: center; }
        .dbv-panel-head h3 { margin: 0; font-size: 15px; }
        .dbv-tablelist { list-style: none; margin: 0; padding: 8px; max-height: 520px; overflow: auto; }
        .dbv-tablelist button { width: 100%; display: flex; justify-content: space-between; gap: 8px; align-items: center; border: 0; background: transparent; border-radius: 8px; padding: 8px 10px; cursor: pointer; font: inherit; font-size: 13px; text-align: left; color: var(--ink); }
        .dbv-tablelist button:hover { background: #f4f7f2; }
        .dbv-tablelist button.is-active { background: #eaf2e6; font-weight: 600; }
        .dbv-count { font-size: 11px; background: #f0f3ee; border-radius: 999px; padding: 2px 8px; color: var(--ink-2); }
        .dbv-meta { display: grid; grid-template-columns: repeat(auto-fit, minmax(180px, 1fr)); gap: 12px; margin: 16px 0; }
        .dbv-meta div { background: #fff; border: 1px solid #e2e7de; border-radius: 12px; padding: 12px 14px; }
        .dbv-meta span { display: block; font-size: 11px; text-transform: uppercase; letter-spacing: .06em; color: #6b756b; }
        .dbv-meta strong { font-size: 14px; word-break: break-all; }
        .dbv-scroll { overflow: auto; max-height: 520px; }
        .dbv-scroll table { border-collapse: collapse; width: 100%; font-size: 12.5px; }
        .dbv-scroll th { position: sticky; top: 0; background: #f6f8f4; text-align: left; padding: 8px 10px; border-bottom: 1px solid #e2e7de; white-space: nowrap; font-size: 11px; text-transform: uppercase; letter-spacing: .04em; color: #5d675d; }
        .dbv-scroll td { padding: 7px 10px; border-bottom: 1px solid #f0f2ee; vertical-align: top; max-width: 280px; }
        .dbv-scroll td > span { display: inline-block; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; max-width: 260px; }
        .dbv-null { color: #98a098; font-style: italic; }
        .dbv-schema { display: flex; flex-wrap: wrap; gap: 6px; }
        .dbv-schema span { font-size: 11.5px; background: #f2f5f0; border: 1px solid #e2e7de; border-radius: 6px; padding: 3px 7px; }
        .dbv-schema b { font-weight: 600; }
        .dbv-toolbar { display: flex; gap: 8px; align-items: center; flex-wrap: wrap; }
        .dbv-search { display: flex; gap: 6px; align-items: center; border: 1px solid #d7ddd4; border-radius: 9px; padding: 6px 10px; background: #fff; }
        .dbv-search input { border: 0; outline: 0; font: inherit; font-size: 13px; width: 150px; }
        .dbv-pager { display: flex; gap: 8px; align-items: center; justify-content: flex-end; padding: 10px 12px; border-top: 1px solid #eef1ec; font-size: 12px; color: var(--ink-2); }
        .dbv-hint { padding: 28px 16px; text-align: center; color: #6b756b; font-size: 13px; }
      `}</style>

      <section className="dash-hero">
        <div className="container">
          <div className="dash-hero-top">
            <div>
              <span className="eyebrow">
                <ShieldCheck size={14} /> Struktur Data
              </span>
              <h1>Database kedua portal.</h1>
              <p>
                Struktur tabel dan isi database warga (Singapura) dan petugas (Sydney). Halaman ini hanya membaca
                data. Password disamarkan.
              </p>
            </div>
            <div className="dash-hero-actions">
              <button type="button" className="btn btn-ghost-light btn-sm" onClick={() => load(true)}>
                <Refresh size={15} /> Muat ulang
              </button>
            </div>
          </div>
        </div>
      </section>

      <div className="container" style={{ paddingTop: 20, paddingBottom: 40 }}>
        {error && <Alert tone="error">{error}</Alert>}
        {loading && !data && <LoadingCard text="Membaca struktur database…" />}

        {data && (
          <>
            <div className="dbv-tabs" style={{ marginBottom: 16 }}>
              {[
                { key: 'own', label: 'Database Petugas', db: data.own },
                { key: 'peer', label: 'Database Warga', db: data.peer },
              ].map((tab) => (
                <button
                  key={tab.key}
                  type="button"
                  className={`dbv-tab ${active === tab.key ? 'is-active' : ''}`}
                  onClick={() => setActive(tab.key)}
                  disabled={!tab.db || Boolean(tab.db.error)}
                >
                  {tab.label}
                  <small>
                    {tab.db?.error
                      ? 'tidak terjangkau'
                      : tab.db
                        ? `${tab.db.tables.length} tabel · ${REGION[tab.db.role] || ''}`
                        : 'memuat…'}
                  </small>
                </button>
              ))}
            </div>

            {source?.error && <Alert tone="warning">{source.error}</Alert>}

            {source && !source.error && (
              <>
                <div className="dbv-meta">
                  <div>
                    <span>Peran</span>
                    <strong>{source.role}</strong>
                  </div>
                  <div>
                    <span>Lokasi</span>
                    <strong>{REGION[source.role] || '-'}</strong>
                  </div>
                  <div>
                    <span>File</span>
                    <strong>{source.dbFile}</strong>
                  </div>
                  <div>
                    <span>Ukuran</span>
                    <strong>{formatBytes(source.fileSize)}</strong>
                  </div>
                  <div>
                    <span>Jumlah tabel</span>
                    <strong>{source.tables.length}</strong>
                  </div>
                </div>

                <div className="dbv-grid">
                  <div className="dbv-panel">
                    <div className="dbv-panel-head" style={{ flexDirection: 'column', alignItems: 'stretch' }}>
                      <h3>Daftar tabel</h3>
                      <label className="dbv-search">
                        <Search size={14} />
                        <input
                          value={query}
                          onChange={(event) => setQuery(event.target.value)}
                          placeholder="Cari tabel…"
                          aria-label="Cari tabel"
                        />
                      </label>
                    </div>
                    <ul className="dbv-tablelist">
                      {filtered.map((item) => (
                        <li key={item.name}>
                          <button
                            type="button"
                            className={item.name === table ? 'is-active' : ''}
                            onClick={() => pick(item.name)}
                          >
                            <span>{item.name}</span>
                            <span className="dbv-count">{item.rows}</span>
                          </button>
                        </li>
                      ))}
                      {!filtered.length && <li className="dbv-hint">Tidak ada tabel yang cocok.</li>}
                    </ul>
                  </div>

                  <div className="dbv-panel">
                    <div className="dbv-panel-head">
                      <div>
                        <h3>{table || 'Pilih tabel'}</h3>
                        {current && (
                          <div className="dbv-schema" style={{ marginTop: 6 }}>
                            {current.columns.map((column) => (
                              <span key={column.name}>
                                <b>{column.name}</b> {column.type}
                                {column.primaryKey ? ' · PK' : ''}
                              </span>
                            ))}
                          </div>
                        )}
                      </div>
                      <div className="dbv-toolbar">
                        <span className="dbv-count">{total} baris</span>
                      </div>
                    </div>

                    {rowsError && <div className="dbv-hint">{rowsError}</div>}

                    {!rowsError && rowsLoading && (
                      <div className="dbv-hint">
                        <Spinner /> Memuat baris…
                      </div>
                    )}

                    {!rowsError && !rowsLoading && rows && (
                      <>
                        <div className="dbv-scroll">
                          <table>
                            <thead>
                              <tr>
                                {columns.map((column) => (
                                  <th key={column}>{column}</th>
                                ))}
                              </tr>
                            </thead>
                            <tbody>
                              {rows.rows.map((row, index) => (
                                <tr key={index}>
                                  {columns.map((column) => (
                                    <td key={column}>
                                      <Cell value={row[column]} />
                                    </td>
                                  ))}
                                </tr>
                              ))}
                              {!rows.rows.length && (
                                <tr>
                                  <td colSpan={columns.length || 1} className="dbv-hint">
                                    Tabel ini belum berisi data.
                                  </td>
                                </tr>
                              )}
                            </tbody>
                          </table>
                        </div>
                        <div className="dbv-pager">
                          <span>
                            Baris {rows.rows.length ? offset + 1 : 0}–{offset + rows.rows.length} dari {total}
                          </span>
                          <button
                            type="button"
                            className="btn btn-ghost btn-sm"
                            disabled={!canPrev || rowsLoading}
                            onClick={() => loadRows(table, Math.max(0, offset - PAGE_SIZE))}
                          >
                            Sebelumnya
                          </button>
                          <button
                            type="button"
                            className="btn btn-ghost btn-sm"
                            disabled={!canNext || rowsLoading}
                            onClick={() => loadRows(table, offset + PAGE_SIZE)}
                          >
                            Berikutnya
                          </button>
                        </div>
                      </>
                    )}
                  </div>
                </div>
              </>
            )}
          </>
        )}
      </div>
    </div>
  );
}

// SQLite adapter using sqlite3 (callbacks wrapped into promises)
let sqlite3;

class SQLiteAdapter {
	constructor(config, logger) {
		this.config = config;
		this.logger = logger;
		this.db = null;
	}

	async connect() {
		try {
			if (!sqlite3) {
				sqlite3 = require('sqlite3');
			}
			const mode = this.config.mode || sqlite3.OPEN_READWRITE | sqlite3.OPEN_CREATE;
			this.db = await new Promise((resolve, reject) => {
				const db = new sqlite3.Database(this.config.filename, mode, (err) => {
					if (err) return reject(err);
					if (this.config.busyTimeout) {
						db.configure('busyTimeout', this.config.busyTimeout);
					}
					resolve(db);
				});
			});
			return this.db;
		} catch (err) {
			throw this._dependencyError('sqlite3', err);
		}
	}

	_run(sql, params = []) {
		return new Promise((resolve, reject) => {
			this.db.run(sql, params, function (err) {
				if (err) return reject(err);
				resolve({ changes: this.changes, lastID: this.lastID });
			});
		});
	}

	_all(sql, params = []) {
		return new Promise((resolve, reject) => {
			this.db.all(sql, params, (err, rows) => {
				if (err) return reject(err);
				resolve(rows);
			});
		});
	}

	async query(sql, params = []) {
		const isSelect = /^\s*select/i.test(sql);
		return isSelect ? this._all(sql, params) : this._run(sql, params);
	}

	async batch(queries) {
		await this._run('BEGIN');
		try {
			const results = [];
			for (const q of queries) {
				const res = await this.query(q.sql, q.params || []);
				results.push(res);
			}
			await this._run('COMMIT');
			return results;
		} catch (err) {
			await this._run('ROLLBACK');
			throw err;
		}
	}

	async transaction(callback) {
		await this._run('BEGIN');
		try {
			const result = await callback({
				query: (sql, params = []) => this.query(sql, params),
				raw: (sql) => this._run(sql)
			});
			await this._run('COMMIT');
			return result;
		} catch (err) {
			await this._run('ROLLBACK');
			throw err;
		}
	}

	async raw(sql) {
		return this._run(sql);
	}

	async explain(sql, params = []) {
		return this._all(`EXPLAIN ${sql}`, params);
	}

	async analyze(table) {
		return this._run(`ANALYZE ${table}`);
	}

	async healthCheck() {
		try {
			await this._all('SELECT 1');
			return { healthy: true };
		} catch (e) {
			return { healthy: false, message: e.message };
		}
	}

	async close() {
		if (this.db) {
			await new Promise((resolve, reject) => this.db.close((e) => (e ? reject(e) : resolve())));
		}
	}

	_dependencyError(pkg, err) {
		const msg = `Missing peer dependency \"${pkg}\". Install it in your project: npm i ${pkg}. Original error: ${err.message}`;
		const e = new Error(msg);
		e.code = 'E_MISSING_PEER';
		return e;
	}
}

module.exports = SQLiteAdapter;



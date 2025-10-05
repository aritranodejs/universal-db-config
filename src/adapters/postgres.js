// PostgreSQL adapter using pg
let Pool;

class PostgresAdapter {
	constructor(config, logger) {
		this.config = config;
		this.logger = logger;
		this.pool = null;
	}

	async connect() {
		try {
			if (!Pool) {
				({ Pool } = require('pg'));
			}
			this.pool = new Pool({
				host: this.config.host,
				port: this.config.port,
				user: this.config.user,
				password: this.config.password,
				database: this.config.database,
				max: this.config.max || 20,
				idleTimeoutMillis: this.config.idleTimeoutMillis || 30000,
				connectionTimeoutMillis: this.config.connectionTimeoutMillis || 2000,
				keepAlive: this.config.keepAlive !== false,
				keepAliveInitialDelayMillis: this.config.keepAliveInitialDelayMillis || 0
			});
			// Apply schema search_path if provided
			if (this.config.schema) {
				const schemas = Array.isArray(this.config.schema) ? this.config.schema : [this.config.schema];
				const ident = schemas.map(s => '"' + String(s).replace(/"/g, '""') + '"').join(', ');
				await this.pool.query(`SET search_path TO ${ident}`);
			}
			return this.pool;
		} catch (err) {
			throw this._dependencyError('pg', err);
		}
	}

	async query(sql, params = []) {
		const res = await this.pool.query(sql, params);
		return res.rows;
	}

	async batch(queries) {
		const client = await this.pool.connect();
		try {
			await client.query('BEGIN');
			const results = [];
			for (const q of queries) {
				const res = await client.query(q.sql, q.params || []);
				results.push(res.rows);
			}
			await client.query('COMMIT');
			return results;
		} catch (err) {
			await client.query('ROLLBACK');
			throw err;
		} finally {
			client.release();
		}
	}

	async transaction(callback) {
		const client = await this.pool.connect();
		try {
			await client.query('BEGIN');
			const result = await callback({
				query: async (sql, params = []) => {
					const res = await client.query(sql, params);
					return res.rows;
				},
				raw: async (sql) => client.query(sql)
			});
			await client.query('COMMIT');
			return result;
		} catch (err) {
			await client.query('ROLLBACK');
			throw err;
		} finally {
			client.release();
		}
	}

	async raw(sql) {
		return this.pool.query(sql);
	}

	async explain(sql, params = []) {
		const res = await this.pool.query(`EXPLAIN ${sql}`, params);
		return res.rows;
	}

	async analyze(table) {
		const res = await this.pool.query(`ANALYZE ${table}`);
		return res.rows;
	}

	async healthCheck() {
		try {
			await this.pool.query('SELECT 1');
			return { healthy: true };
		} catch (e) {
			return { healthy: false, message: e.message };
		}
	}

	async close() {
		if (this.pool) {
			await this.pool.end();
		}
	}

	_dependencyError(pkg, err) {
		const msg = `Missing peer dependency \"${pkg}\". Install it in your project: npm i ${pkg}. Original error: ${err.message}`;
		const e = new Error(msg);
		e.code = 'E_MISSING_PEER';
		return e;
	}
}

module.exports = PostgresAdapter;



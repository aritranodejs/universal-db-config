// MySQL/MariaDB adapter using mysql2/promise
let mysql;

class MySQLAdapter {
	constructor(config, logger) {
		this.config = config;
		this.logger = logger;
		this.pool = null;
	}

	async connect() {
		try {
			if (!mysql) {
				mysql = require('mysql2/promise');
			}
			this.pool = mysql.createPool({
				host: this.config.host,
				port: this.config.port,
				user: this.config.user,
				password: this.config.password,
				database: this.config.database,
				connectionLimit: this.config.connectionLimit || 10,
				waitForConnections: this.config.waitForConnections !== false,
				queueLimit: this.config.queueLimit || 0,
				enableKeepAlive: this.config.enableKeepAlive !== false,
				keepAliveInitialDelay: this.config.keepAliveInitialDelay || 0,
				charset: this.config.charset || 'utf8mb4',
				timezone: this.config.timezone || '+00:00',
				supportBigNumbers: this.config.supportBigNumbers !== false,
				bigNumberStrings: !!this.config.bigNumberStrings,
				dateStrings: !!this.config.dateStrings,
				multipleStatements: !!this.config.multipleStatements
			});
			return this.pool;
		} catch (err) {
			throw this._dependencyError('mysql2', err);
		}
	}

	async query(sql, params = []) {
		const [rows] = await this.pool.execute(sql, params);
		return rows;
	}

	async batch(queries) {
		const conn = await this.pool.getConnection();
		try {
			await conn.beginTransaction();
			const results = [];
			for (const q of queries) {
				const [rows] = await conn.execute(q.sql, q.params || []);
				results.push(rows);
			}
			await conn.commit();
			return results;
		} catch (err) {
			await conn.rollback();
			throw err;
		} finally {
			conn.release();
		}
	}

	async transaction(callback) {
		const conn = await this.pool.getConnection();
		try {
			await conn.beginTransaction();
			const result = await callback({
				query: async (sql, params = []) => {
					const [rows] = await conn.execute(sql, params);
					return rows;
				},
				raw: async (sql) => conn.query(sql)
			});
			await conn.commit();
			return result;
		} catch (err) {
			await conn.rollback();
			throw err;
		} finally {
			conn.release();
		}
	}

	async raw(sql) {
		return this.pool.query(sql);
	}

	async explain(sql, params = []) {
		const [rows] = await this.pool.execute(`EXPLAIN ${sql}`, params);
		return rows;
	}

	async analyze(table) {
		const [rows] = await this.pool.query(`ANALYZE TABLE \`${table}\``);
		return rows;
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

module.exports = MySQLAdapter;



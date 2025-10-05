// Microsoft SQL Server adapter using mssql
let mssql;

class MSSQLAdapter {
	constructor(config, logger) {
		this.config = config;
		this.logger = logger;
		this.pool = null;
	}

	async connect() {
		try {
			if (!mssql) {
				mssql = require('mssql');
			}
			this.pool = await mssql.connect({
				server: this.config.server,
				port: this.config.port,
				authentication: {
					type: 'default',
					options: {
						userName: this.config.user,
						password: this.config.password
					}
				},
				database: this.config.database,
				options: this.config.options || {
					encrypt: true,
					trustServerCertificate: false,
					enableArithAbort: true,
					requestTimeout: 30000
				},
				pool: this.config.pool || { max: 10, min: 0, idleTimeoutMillis: 30000 }
			});
			return this.pool;
		} catch (err) {
			throw this._dependencyError('mssql', err);
		}
	}

	async query(sql, params = []) {
		const request = this.pool.request();
		params.forEach((v, i) => request.input(`p${i}`, v));
		const result = await request.query(sql);
		return result.recordset;
	}

	async batch(queries) {
		const transaction = new mssql.Transaction(this.pool);
		await transaction.begin();
		try {
			const results = [];
			for (const q of queries) {
				const request = new mssql.Request(transaction);
				(q.params || []).forEach((v, i) => request.input(`p${i}`, v));
				const res = await request.query(q.sql);
				results.push(res.recordset);
			}
			await transaction.commit();
			return results;
		} catch (err) {
			await transaction.rollback();
			throw err;
		}
	}

	async transaction(callback) {
		const transaction = new mssql.Transaction(this.pool);
		await transaction.begin();
		try {
			const result = await callback({
				query: async (sql, params = []) => {
					const request = new mssql.Request(transaction);
					params.forEach((v, i) => request.input(`p${i}`, v));
					const res = await request.query(sql);
					return res.recordset;
				},
				raw: async (sql) => new mssql.Request(transaction).query(sql)
			});
			await transaction.commit();
			return result;
		} catch (err) {
			await transaction.rollback();
			throw err;
		}
	}

	async raw(sql) {
		return this.pool.request().query(sql);
	}

	async explain(sql) {
		// MSSQL uses SHOWPLAN; simple approach using SET SHOWPLAN_TEXT
		const request = this.pool.request();
		await request.query('SET SHOWPLAN_TEXT ON');
		const plan = await request.query(sql);
		await request.query('SET SHOWPLAN_TEXT OFF');
		return plan.recordset;
	}

	async analyze(table) {
		// Update statistics
		const res = await this.pool.request().query(`UPDATE STATISTICS ${table}`);
		return res.rowsAffected;
	}

	async healthCheck() {
		try {
			await this.pool.request().query('SELECT 1');
			return { healthy: true };
		} catch (e) {
			return { healthy: false, message: e.message };
		}
	}

	async close() {
		if (this.pool) {
			await this.pool.close();
		}
	}

	_dependencyError(pkg, err) {
		const msg = `Missing peer dependency \"${pkg}\". Install it in your project: npm i ${pkg}. Original error: ${err.message}`;
		const e = new Error(msg);
		e.code = 'E_MISSING_PEER';
		return e;
	}
}

module.exports = MSSQLAdapter;



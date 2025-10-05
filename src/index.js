const dotenv = require('dotenv');
const MySQLAdapter = require('./adapters/mysql');
const PostgresAdapter = require('./adapters/postgres');
const MongoDBAdapter = require('./adapters/mongodb');
const RedisAdapter = require('./adapters/redis');
const SQLiteAdapter = require('./adapters/sqlite');
const MSSQLAdapter = require('./adapters/mssql');
const QueryCache = require('./utils/cache');
const RetryManager = require('./utils/retry');
const QueryOptimizer = require('./utils/optimizer');
const QueryBuilder = require('./utils/query-builder');
const Logger = require('./utils/logger');

dotenv.config();

class UniversalDB {
	constructor(config = {}) {
		this.config = this.parseConfig(config);
		this.adapter = null;
		this.connection = null;

		// Initialize optimization features
		this.cache = config.cache !== false ? new QueryCache({
			ttl: config.cacheTTL || 300000,
			maxSize: config.cacheMaxSize || 100
		}) : null;

		this.retryManager = new RetryManager({
			maxRetries: config.maxRetries || 3,
			retryDelay: config.retryDelay || 1000,
			backoff: config.backoff !== false
		});

		this.optimizer = new QueryOptimizer();
		this.logger = new Logger(config.logging || false);
		this.queryBuilder = new QueryBuilder(this.config.type, { schema: this.config.schema });

		// Performance metrics
		this.metrics = {
			queries: 0,
			cacheHits: 0,
			cacheMisses: 0,
			avgQueryTime: 0,
			errors: 0
		};
	}

	parseConfig(config) {
		const dbType = config.type || process.env.DB_TYPE || 'mysql';

		const defaultConfigs = {
			mysql: {
				host: config.host || process.env.DB_HOST || 'localhost',
				port: config.port || process.env.DB_PORT || 3306,
				user: config.user || process.env.DB_USER || 'root',
				password: config.password || process.env.DB_PASSWORD || '',
				database: config.database || process.env.DB_NAME || 'test',
				connectionLimit: config.connectionLimit || 10,
				waitForConnections: true,
				queueLimit: 0,
				enableKeepAlive: true,
				keepAliveInitialDelay: 0,
				charset: 'utf8mb4',
				timezone: '+00:00',
				supportBigNumbers: true,
				bigNumberStrings: false,
				dateStrings: false,
				multipleStatements: false
			},
			postgres: {
				host: config.host || process.env.DB_HOST || 'localhost',
				port: config.port || process.env.DB_PORT || 5432,
				user: config.user || process.env.DB_USER || 'postgres',
				password: config.password || process.env.DB_PASSWORD || '',
				database: config.database || process.env.DB_NAME || 'postgres',
				schema: config.schema || (process.env.DB_SCHEMA ? process.env.DB_SCHEMA.split(',').map(s => s.trim()).filter(Boolean) : undefined),
				max: config.max || 20,
				idleTimeoutMillis: 30000,
				connectionTimeoutMillis: 2000,
				statement_timeout: 30000,
				query_timeout: 30000,
				keepAlive: true,
				keepAliveInitialDelayMillis: 0
			},
			mongodb: {
				host: config.host || process.env.DB_HOST || 'localhost',
				port: config.port || process.env.DB_PORT || 27017,
				database: config.database || process.env.DB_NAME || 'test',
				user: config.user || process.env.DB_USER,
				password: config.password || process.env.DB_PASSWORD,
				authSource: config.authSource || 'admin',
				maxPoolSize: config.maxPoolSize || 50,
				minPoolSize: config.minPoolSize || 10,
				maxIdleTimeMS: 60000,
				serverSelectionTimeoutMS: 5000,
				socketTimeoutMS: 45000,
				compressors: ['zlib'],
				zlibCompressionLevel: 6
			},
			redis: {
				host: config.host || process.env.REDIS_HOST || 'localhost',
				port: config.port || process.env.REDIS_PORT || 6379,
				password: config.password || process.env.REDIS_PASSWORD,
				db: config.db || 0,
				lazyConnect: false,
				keepAlive: 30000,
				connectTimeout: 10000,
				commandTimeout: 5000,
				enableOfflineQueue: true,
				enableReadyCheck: true
			},
			sqlite: {
				filename: config.filename || process.env.DB_PATH || ':memory:',
				mode: config.mode,
				busyTimeout: 5000
			},
			mssql: {
				server: config.host || process.env.DB_HOST || 'localhost',
				port: config.port || process.env.DB_PORT || 1433,
				user: config.user || process.env.DB_USER || 'sa',
				password: config.password || process.env.DB_PASSWORD || '',
				database: config.database || process.env.DB_NAME || 'master',
				options: {
					encrypt: config.encrypt !== undefined ? config.encrypt : true,
					trustServerCertificate: config.trustServerCertificate || false,
					enableArithAbort: true,
					connectionTimeout: 15000,
					requestTimeout: 30000,
					cancelTimeout: 5000
				},
				pool: {
					max: config.poolMax || 10,
					min: config.poolMin || 0,
					idleTimeoutMillis: 30000
				}
			}
		};

		return {
			type: dbType.toLowerCase(),
			...defaultConfigs[dbType.toLowerCase()],
			...config
		};
	}

	async connect() {
		try {
			switch (this.config.type) {
				case 'mysql':
				case 'mariadb':
					this.adapter = new MySQLAdapter(this.config, this.logger);
					break;
				case 'postgres':
				case 'postgresql':
					this.adapter = new PostgresAdapter(this.config, this.logger);
					break;
				case 'mongodb':
				case 'mongo':
					this.adapter = new MongoDBAdapter(this.config, this.logger);
					break;
				case 'redis':
					this.adapter = new RedisAdapter(this.config, this.logger);
					break;
				case 'sqlite':
				case 'sqlite3':
					this.adapter = new SQLiteAdapter(this.config, this.logger);
					break;
				case 'mssql':
				case 'sqlserver':
					this.adapter = new MSSQLAdapter(this.config, this.logger);
					break;
				default:
					throw new Error(`Unsupported database type: ${this.config.type}`);
			}

			this.connection = await this.retryManager.execute(() => this.adapter.connect());
			this.logger.info(`✓ Connected to ${this.config.type} database`);
			return this.connection;
		} catch (error) {
			this.metrics.errors++;
			throw new Error(`Failed to connect to ${this.config.type}: ${error.message}`);
		}
	}

	async query(sql, params = [], options = {}) {
		if (!this.adapter) {
			throw new Error('Database not connected. Call connect() first.');
		}

		const startTime = Date.now();
		this.metrics.queries++;

		try {
			const cacheKey = options.cache !== false && this.cache 
				? this.cache.generateKey(sql, params) 
				: null;

			if (cacheKey && !options.skipCache) {
				const cached = this.cache.get(cacheKey);
				if (cached) {
					this.metrics.cacheHits++;
					this.logger.debug('Cache hit', { sql, params });
					return cached;
				}
				this.metrics.cacheMisses++;
			}

			const optimizedSQL = options.optimize !== false 
				? this.optimizer.optimize(sql) 
				: sql;

			const result = await this.retryManager.execute(() => 
				this.adapter.query(optimizedSQL, params)
			);

			if (cacheKey && options.cache !== false) {
				this.cache.set(cacheKey, result, options.cacheTTL);
			}

			const queryTime = Date.now() - startTime;
			this.metrics.avgQueryTime = 
				(this.metrics.avgQueryTime * (this.metrics.queries - 1) + queryTime) / this.metrics.queries;

			this.logger.debug('Query executed', { sql, params, time: queryTime });
			return result;
		} catch (error) {
			this.metrics.errors++;
			this.logger.error('Query failed', { sql, params, error: error.message });
			throw error;
		}
	}

	async batch(queries, options = {}) {
		if (!this.adapter || !this.adapter.batch) {
			const results = [];
			for (const q of queries) {
				results.push(await this.query(q.sql, q.params, options));
			}
			return results;
		}
		return await this.adapter.batch(queries, options);
	}

	async transaction(callback) {
		if (!this.adapter || !this.adapter.transaction) {
			throw new Error('Transactions not supported for this database type');
		}
		return await this.adapter.transaction(callback);
	}

	async raw(sql) {
		if (!this.adapter) {
			throw new Error('Database not connected. Call connect() first.');
		}
		return await this.adapter.raw(sql);
	}

	builder() {
		return this.queryBuilder;
	}

	async close() {
		if (this.adapter) {
			await this.adapter.close();
			this.logger.info(`✓ Disconnected from ${this.config.type} database`);
		}
		if (this.cache) {
			this.cache.clear();
		}
	}

	getConnection() {
		return this.connection;
	}

	async healthCheck() {
		if (!this.adapter) {
			return { healthy: false, message: 'Not connected' };
		}
		return await this.adapter.healthCheck();
	}

	getMetrics() {
		const cacheSize = this.cache ? this.cache.size() : 0;
		const cacheHitRate = this.metrics.queries > 0
			? ((this.metrics.cacheHits / this.metrics.queries) * 100).toFixed(2)
			: 0;

		return {
			...this.metrics,
			cacheSize,
			cacheHitRate: `${cacheHitRate}%`,
			uptime: process.uptime()
		};
	}

	clearCache() {
		if (this.cache) {
			this.cache.clear();
			this.logger.info('Cache cleared');
		}
	}

	async warmupCache(queries) {
		if (!this.cache) return;
		this.logger.info('Warming up cache...');
		for (const q of queries) {
			await this.query(q.sql, q.params, { cache: true });
		}
		this.logger.info('Cache warmup complete');
	}

	async analyze(table) {
		if (!this.adapter || !this.adapter.analyze) {
			throw new Error('Table analysis not supported for this database type');
		}
		return await this.adapter.analyze(table);
	}

	async explain(sql, params = []) {
		if (!this.adapter || !this.adapter.explain) {
			throw new Error('Query explain not supported for this database type');
		}
		return await this.adapter.explain(sql, params);
	}
}

async function connect(config) {
	const db = new UniversalDB(config);
	await db.connect();
	return db;
}

async function connectFromURL(url) {
	const parsedConfig = parseConnectionURL(url);
	return await connect(parsedConfig);
}

function parseConnectionURL(url) {
	const regex = /^(\w+):\/\/(?:([^:]+):([^@]+)@)?([^:/]+)(?::(\d+))?\/(.+)$/;
	const match = url.match(regex);
	if (!match) {
		throw new Error('Invalid connection URL format');
	}
	return {
		type: match[1],
		user: match[2],
		password: match[3],
		host: match[4],
		port: match[5] ? parseInt(match[5]) : undefined,
		database: match[6]
	};
}

module.exports = {
	UniversalDB,
	connect,
	connectFromURL
};



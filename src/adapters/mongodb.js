// MongoDB adapter using mongodb driver
let mongodb;

class MongoDBAdapter {
	constructor(config, logger) {
		this.config = config;
		this.logger = logger;
		this.client = null;
		this.db = null;
	}

	_buildUri() {
		const auth = this.config.user && this.config.password
			? `${encodeURIComponent(this.config.user)}:${encodeURIComponent(this.config.password)}@`
			: '';
		return `mongodb://${auth}${this.config.host}:${this.config.port}`;
	}

	async connect() {
		try {
			if (!mongodb) {
				mongodb = require('mongodb');
			}
			const { MongoClient } = mongodb;
			const uri = this._buildUri();
			this.client = new MongoClient(uri, {
				authSource: this.config.authSource || 'admin',
				maxPoolSize: this.config.maxPoolSize || 50,
				minPoolSize: this.config.minPoolSize || 0,
				maxIdleTimeMS: this.config.maxIdleTimeMS || 60000,
				serverSelectionTimeoutMS: this.config.serverSelectionTimeoutMS || 5000,
				socketTimeoutMS: this.config.socketTimeoutMS || 45000,
				compressors: this.config.compressors || ['zlib'],
				zlibCompressionLevel: this.config.zlibCompressionLevel || 6
			});
			await this.client.connect();
			this.db = this.client.db(this.config.database);
			return this.db;
		} catch (err) {
			throw this._dependencyError('mongodb', err);
		}
	}

	async query(operation, params = []) {
		// For MongoDB, expose a minimal wrapper that executes a function with db
		if (typeof operation === 'function') {
			return operation(this.db);
		}
		throw new Error('MongoDB adapter expects a function(db) for query');
	}

	async transaction(callback) {
		const session = this.client.startSession();
		let result;
		try {
			await session.withTransaction(async () => {
				result = await callback({
					run: async (fn) => fn(this.db, session)
				});
			});
			return result;
		} finally {
			session.endSession();
		}
	}

	async raw(fn) {
		return fn(this.db);
	}

	async analyze(collection) {
		return this.db.command({ validate: collection });
	}

	explain(collection, pipelineOrQuery = {}, options = {}) {
		const coll = this.db.collection(collection);
		if (Array.isArray(pipelineOrQuery)) {
			return coll.aggregate(pipelineOrQuery, options).explain();
		}
		return coll.find(pipelineOrQuery, options).explain();
	}

	async healthCheck() {
		try {
			await this.db.command({ ping: 1 });
			return { healthy: true };
		} catch (e) {
			return { healthy: false, message: e.message };
		}
	}

	async close() {
		if (this.client) {
			await this.client.close();
		}
	}

	_dependencyError(pkg, err) {
		const msg = `Missing peer dependency \"${pkg}\". Install it in your project: npm i ${pkg}. Original error: ${err.message}`;
		const e = new Error(msg);
		e.code = 'E_MISSING_PEER';
		return e;
	}
}

module.exports = MongoDBAdapter;



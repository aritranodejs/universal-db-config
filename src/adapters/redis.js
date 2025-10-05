// Redis adapter using redis v4
let redis;

class RedisAdapter {
	constructor(config, logger) {
		this.config = config;
		this.logger = logger;
		this.client = null;
	}

	async connect() {
		try {
			if (!redis) {
				redis = require('redis');
			}
			this.client = redis.createClient({
				socket: {
					host: this.config.host,
					port: this.config.port,
					keepAlive: this.config.keepAlive || 30000,
					connectTimeout: this.config.connectTimeout || 10000
				},
				password: this.config.password,
				database: this.config.db || 0
			});
			this.client.on('error', (err) => this.logger.error('Redis error', { error: err.message }));
			await this.client.connect();
			return this.client;
		} catch (err) {
			throw this._dependencyError('redis', err);
		}
	}

	async query(command, args = []) {
		// command as string, e.g., 'get', 'set'
		if (typeof this.client[command] !== 'function') {
			throw new Error(`Unsupported Redis command: ${command}`);
		}
		return this.client[command](...args);
	}

	async raw(fn) {
		return fn(this.client);
	}

	async healthCheck() {
		try {
			await this.client.ping();
			return { healthy: true };
		} catch (e) {
			return { healthy: false, message: e.message };
		}
	}

	async close() {
		if (this.client) {
			await this.client.quit();
		}
	}

	_dependencyError(pkg, err) {
		const msg = `Missing peer dependency \"${pkg}\". Install it in your project: npm i ${pkg}. Original error: ${err.message}`;
		const e = new Error(msg);
		e.code = 'E_MISSING_PEER';
		return e;
	}
}

module.exports = RedisAdapter;



class QueryCache {
	constructor(options = {}) {
		this.ttl = options.ttl || 300000;
		this.maxSize = options.maxSize || 100;
		this.cache = new Map();
		this.hits = 0;
		this.misses = 0;
	}

	generateKey(sql, params) {
		return `${sql}:${JSON.stringify(params)}`;
	}

	get(key) {
		const item = this.cache.get(key);
		if (!item) {
			this.misses++;
			return null;
		}
		if (Date.now() > item.expiry) {
			this.cache.delete(key);
			this.misses++;
			return null;
		}
		this.hits++;
		item.lastAccess = Date.now();
		return item.data;
	}

	set(key, data, ttl) {
		if (this.cache.size >= this.maxSize) {
			const oldestKey = this.findOldest();
			this.cache.delete(oldestKey);
		}
		this.cache.set(key, {
			data,
			expiry: Date.now() + (ttl || this.ttl),
			lastAccess: Date.now()
		});
	}

	findOldest() {
		let oldestKey = null;
		let oldestTime = Infinity;
		for (const [key, value] of this.cache.entries()) {
			if (value.lastAccess < oldestTime) {
				oldestTime = value.lastAccess;
				oldestKey = key;
			}
		}
		return oldestKey;
	}

	clear() {
		this.cache.clear();
		this.hits = 0;
		this.misses = 0;
	}

	size() {
		return this.cache.size;
	}

	getStats() {
		return {
			size: this.cache.size,
			hits: this.hits,
			misses: this.misses,
			hitRate: this.hits / (this.hits + this.misses) || 0
		};
	}
}

module.exports = QueryCache;



class RetryManager {
	constructor(options = {}) {
		this.maxRetries = options.maxRetries || 3;
		this.retryDelay = options.retryDelay || 1000;
		this.backoff = options.backoff !== false;
	}

	async execute(fn, attempt = 0) {
		try {
			return await fn();
		} catch (error) {
			if (attempt >= this.maxRetries) {
				throw error;
			}
			if (!this.isRetryable(error)) {
				throw error;
			}
			const delay = this.backoff 
				? this.retryDelay * Math.pow(2, attempt)
				: this.retryDelay;
			await this.sleep(delay);
			return this.execute(fn, attempt + 1);
		}
	}

	isRetryable(error) {
		const retryableErrors = [
			'ECONNREFUSED',
			'ETIMEDOUT',
			'ENOTFOUND',
			'PROTOCOL_CONNECTION_LOST',
			'ER_LOCK_WAIT_TIMEOUT',
			'ER_LOCK_DEADLOCK'
		];
		return retryableErrors.some(code => 
			error.code === code || (error.message && error.message.includes(code))
		);
	}

	sleep(ms) {
		return new Promise(resolve => setTimeout(resolve, ms));
	}
}

module.exports = RetryManager;



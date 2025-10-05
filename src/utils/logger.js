class Logger {
	constructor(enabled = false) {
		this.enabled = enabled;
	}

	info(message, meta = {}) {
		if (this.enabled) {
			console.log(`[INFO] ${new Date().toISOString()} - ${message}`, meta);
		}
	}

	debug(message, meta = {}) {
		if (this.enabled) {
			console.log(`[DEBUG] ${new Date().toISOString()} - ${message}`, meta);
		}
	}

	error(message, meta = {}) {
		if (this.enabled) {
			console.error(`[ERROR] ${new Date().toISOString()} - ${message}`, meta);
		}
	}

	warn(message, meta = {}) {
		if (this.enabled) {
			console.warn(`[WARN] ${new Date().toISOString()} - ${message}`, meta);
		}
	}
}

module.exports = Logger;



class QueryOptimizer {
	optimize(sql) {
		let optimized = sql;
		optimized = optimized.replace(/\s+/g, ' ').trim();
		optimized = this.optimizeSelect(optimized);
		optimized = this.optimizeWhere(optimized);
		return optimized;
	}

	optimizeSelect(sql) {
		if (sql.match(/SELECT\s+\*/i)) {
			console.warn('Warning: Using SELECT * may impact performance. Specify columns explicitly.');
		}
		return sql;
	}

	optimizeWhere(sql) {
		if (sql.match(/WHERE.*LIKE\s+'%/i)) {
			console.warn('Warning: Leading wildcard in LIKE query will prevent index usage.');
		}
		return sql;
	}

	suggest(sql) {
		const suggestions = [];
		if (sql.match(/SELECT\s+\*/i)) {
			suggestions.push('Consider selecting specific columns instead of SELECT *');
		}
		if (sql.match(/WHERE.*OR/i)) {
			suggestions.push('OR conditions may prevent index usage. Consider using UNION or IN clause');
		}
		if (!sql.match(/LIMIT/i) && sql.match(/SELECT/i)) {
			suggestions.push('Consider adding LIMIT clause to prevent large result sets');
		}
		return suggestions;
	}
}

module.exports = QueryOptimizer;



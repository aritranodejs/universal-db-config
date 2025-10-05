class QueryBuilder {
	constructor(dbType, options = {}) {
		this.dbType = (dbType || '').toLowerCase();
		this.defaultSchema = options.schema; // e.g., 'public' or ['service_a','public']
		this.reset();
	}

	reset() {
		this.parts = {
			select: [],
			from: '',
			where: [],
			orderBy: [],
			groupBy: [],
			having: [],
			limit: null,
			offset: null,
			joins: []
		};
		this.params = [];
		return this;
	}

	select(...columns) {
		this.parts.select = columns.length > 0 ? columns : ['*'];
		return this;
	}

	from(table) {
		this.parts.from = this.qualifyTable(table);
		return this;
	}

	where(column, operator, value) {
		if (arguments.length === 2) {
			value = operator;
			operator = '=';
		}
		this.parts.where.push({ column, operator, value });
		return this;
	}

	andWhere(column, operator, value) {
		return this.where(column, operator, value);
	}

	orWhere(column, operator, value) {
		if (arguments.length === 2) {
			value = operator;
			operator = '=';
		}
		this.parts.where.push({ column, operator, value, logic: 'OR' });
		return this;
	}

	whereIn(column, values) {
		this.parts.where.push({ column, operator: 'IN', values });
		return this;
	}

	join(table, condition) {
		this.parts.joins.push({ type: 'INNER', table: this.qualifyTable(table), condition });
		return this;
	}

	leftJoin(table, condition) {
		this.parts.joins.push({ type: 'LEFT', table: this.qualifyTable(table), condition });
		return this;
	}

	orderBy(column, direction = 'ASC') {
		this.parts.orderBy.push({ column, direction });
		return this;
	}

	groupBy(...columns) {
		this.parts.groupBy = columns;
		return this;
	}

	having(column, operator, value) {
		this.parts.having.push({ column, operator, value });
		return this;
	}

	limit(count) {
		this.parts.limit = count;
		return this;
	}

	offset(count) {
		this.parts.offset = count;
		return this;
	}

	toSQL() {
		this.params = [];
		let sql = 'SELECT ';
		sql += this.parts.select.join(', ');
		sql += ` FROM ${this.parts.from}`;

		for (const join of this.parts.joins) {
			sql += ` ${join.type} JOIN ${join.table} ON ${join.condition}`;
		}

		if (this.parts.where.length > 0) {
			sql += ' WHERE ';
			const clauses = [];
			for (let i = 0; i < this.parts.where.length; i++) {
				const w = this.parts.where[i];
				const logic = i > 0 ? ` ${w.logic || 'AND'} ` : '';
				if (w.operator === 'IN') {
					for (const v of w.values) this.params.push(v);
					const startIndex = this.params.length - w.values.length + 1;
					const placeholders = w.values.map((_, idx) => this.getPlaceholder(startIndex + idx)).join(', ');
					clauses.push(`${logic}${w.column} IN (${placeholders})`);
				} else {
					this.params.push(w.value);
					const placeholder = this.getPlaceholder(this.params.length);
					clauses.push(`${logic}${w.column} ${w.operator} ${placeholder}`);
				}
			}
			sql += clauses.join('');
		}

		if (this.parts.groupBy.length > 0) {
			sql += ` GROUP BY ${this.parts.groupBy.join(', ')}`;
		}

		if (this.parts.having.length > 0) {
			sql += ' HAVING ';
			const havingClauses = [];
			for (const h of this.parts.having) {
				this.params.push(h.value);
				havingClauses.push(`${h.column} ${h.operator} ${this.getPlaceholder(this.params.length)}`);
			}
			sql += havingClauses.join(' AND ');
		}

		if (this.parts.orderBy.length > 0) {
			sql += ' ORDER BY ';
			sql += this.parts.orderBy.map(o => `${o.column} ${o.direction}`).join(', ');
		}

		if (this.parts.limit !== null && this.parts.limit !== undefined) {
			sql += ` LIMIT ${this.parts.limit}`;
		}
		if (this.parts.offset !== null && this.parts.offset !== undefined) {
			sql += ` OFFSET ${this.parts.offset}`;
		}

		return { sql, params: this.params };
	}

	qualifyTable(table) {
		if (this.dbType !== 'postgres') return table;
		// if already qualified (schema.table), keep as is
		if (String(table).includes('.')) return table;
		// if defaultSchema is array, use first as default qualifier
		const schema = Array.isArray(this.defaultSchema) ? this.defaultSchema[0] : this.defaultSchema;
		if (!schema) return table;
		return `${schema}.${table}`;
	}

	getPlaceholder(index) {
		if (this.dbType === 'postgres') {
			return `$${index}`;
		} else if (this.dbType === 'mssql') {
			return `@p${index}`;
		}
		return '?';
	}

	async execute(db) {
		const { sql, params } = this.toSQL();
		const result = await db.query(sql, params);
		this.reset();
		return result;
	}
}

module.exports = QueryBuilder;



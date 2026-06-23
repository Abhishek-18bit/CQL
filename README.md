# CSV Query Compiler

A compiler that translates SQL-like queries for CSV files into executable Python code.

## Features

- ✅ **SQL-like syntax** for querying CSV files
- ✅ **SELECT** with column selection and aliases
- ✅ **WHERE** clause with comparison operators and logical operators (AND, OR, NOT)
- ✅ **GROUP BY** with aggregate functions (COUNT, SUM, AVG, MIN, MAX)
- ✅ **HAVING** clause for filtering grouped results
- ✅ **ORDER BY** with ASC/DESC ordering
- ✅ **LIMIT** to restrict result count
- ✅ **DISTINCT** to remove duplicates
- ✅ **Aggregate functions**: COUNT, SUM, AVG, MIN, MAX
- ✅ **String functions**: UPPER, LOWER
- ✅ **Arithmetic operations**: +, -, *, /
- ✅ **Semantic validation** with error reporting
- ✅ **Code generation** to efficient Python

## Architecture

The compiler consists of four main phases:

1. **Lexical Analysis** (`lexer.py`) - Tokenizes the query string
2. **Parsing** (`parser.py`) - Builds an Abstract Syntax Tree (AST)
3. **Semantic Analysis** (`semantic_analyzer.py`) - Validates the query
4. **Code Generation** (`code_generator.py`) - Generates executable Python code

## Installation

No external dependencies required! Uses only Python standard library.

```bash
# Clone or download the project
cd csv_query_compiler

# Make compiler executable (optional)
chmod +x compiler.py
```

## Usage

### Basic Usage

```bash
# Compile a query from a file
python compiler.py examples/query1.sql -c employees.csv -o output.py

# Run the generated code
python output.py
```

### Inline Queries

```bash
# Compile and run inline query
python compiler.py -q "SELECT * FROM employees.csv WHERE age > 30" -c employees.csv --run
```

### Advanced Options

```bash
# Show Abstract Syntax Tree
python compiler.py examples/query1.sql --show-ast

# Show tokens
python compiler.py examples/query1.sql --show-tokens

# Compile and execute immediately
python compiler.py examples/query2.sql -c employees.csv --run
```

## Web UI (New)

You can now run a browser-based SQL workspace with:

- SQL editor with syntax highlighting and error line/column marker
- CSV upload + schema preview (column names and inferred types)
- Run output tabs: Results, Errors, Generated Python, AST, Tokens
- Result table sorting, filtering, pagination, CSV export
- Query history and saved snippets (stored in browser local storage)

Start the web app:

```bash
python web_app.py
```

Then open:

```text
http://127.0.0.1:8000
```

## Deployment

The app is deployment-friendly through Docker and listens on `HOST` and `PORT` environment variables when provided.

See [`DEPLOYMENT.md`](DEPLOYMENT.md) for Docker, Render, Fly.io, and Railway setup notes.

## Query Syntax

### SELECT Statement

```sql
SELECT column1, column2, ...
FROM file.csv | table_name
[WHERE condition]
[GROUP BY column1, column2, ...]
[HAVING condition]
[ORDER BY column1 [ASC|DESC], ...]
[LIMIT n]
```

### Multiple Queries In One Run

You can execute multiple statements by separating them with semicolons:

```sql
SELECT name FROM employees.csv LIMIT 3;
SELECT department, COUNT(*) as c
FROM employees.csv
GROUP BY department
ORDER BY c DESC;
```

This works in both:
- CLI (`python compiler.py -q "..." --run`)
- Web UI (`python web_app.py`, then run semicolon-separated statements)

### CREATE TABLE Statement

```sql
CREATE TABLE employees_local (
  id INT,
  name TEXT,
  salary FLOAT
);
```

Creates:
- `data/tables/employees_local.csv`
- `data/tables/employees_local.meta.json`

### INSERT INTO Statement

```sql
INSERT INTO employees_local VALUES (1, 'Aman', 50000);
INSERT INTO employees_local VALUES (2, 'Riya', 72000);
```

### Querying Created Tables

```sql
SELECT name, salary
FROM employees_local
ORDER BY salary DESC;
```

You can reference:
- a managed table name (e.g. `employees_local`)
- or a CSV file (e.g. `employees.csv`)

### Examples

**1. Simple SELECT with filtering:**
```sql
SELECT name, age, salary
FROM employees.csv
WHERE age > 30 AND department = 'Engineering'
ORDER BY salary DESC
LIMIT 5
```

**2. Aggregation with GROUP BY:**
```sql
SELECT department, COUNT(*) as count, AVG(salary) as avg_sal
FROM employees.csv
GROUP BY department
ORDER BY avg_sal DESC
```

**3. Complex query with HAVING:**
```sql
SELECT department, SUM(salary) as total
FROM employees.csv
WHERE age < 40
GROUP BY department
HAVING COUNT(*) >= 2
ORDER BY total DESC
```

**4. String functions:**
```sql
SELECT UPPER(name) as name_upper, LOWER(department) as dept_lower
FROM employees.csv
WHERE age > 25
```

**5. Arithmetic operations:**
```sql
SELECT name, salary, salary * 1.1 as raised_salary
FROM employees.csv
ORDER BY salary DESC
```

## Supported Operations

### Comparison Operators
- `=` - Equals
- `!=` - Not equals
- `<` - Less than
- `>` - Greater than
- `<=` - Less than or equal
- `>=` - Greater than or equal

### Logical Operators
- `AND` - Logical AND
- `OR` - Logical OR
- `NOT` - Logical NOT

### Arithmetic Operators
- `+` - Addition
- `-` - Subtraction
- `*` - Multiplication
- `/` - Division

### Aggregate Functions
- `COUNT(*)` or `COUNT(column)` - Count rows
- `SUM(column)` - Sum values
- `AVG(column)` - Average value
- `MIN(column)` - Minimum value
- `MAX(column)` - Maximum value

### String Functions
- `UPPER(column)` - Convert to uppercase
- `LOWER(column)` - Convert to lowercase

## Example Workflow

```bash
# 1. Create a query file
cat > myquery.sql << EOF
SELECT department, COUNT(*) as employees, AVG(salary) as avg_salary
FROM employees.csv
GROUP BY department
HAVING AVG(salary) > 70000
ORDER BY avg_salary DESC
EOF

# 2. Compile the query
python compiler.py myquery.sql -c employees.csv -o analyze_departments.py

# 3. Run the compiled code
python analyze_departments.py
```

Output:
```
department,employees,avg_salary
Engineering,88600.0,5
Sales,78666.67,3
```

## File Structure

```
csv_query_compiler/
├── compiler.py           # Main entry point
├── lexer.py             # Lexical analyzer
├── parser.py            # Parser (builds AST)
├── ast_nodes.py         # AST node definitions
├── semantic_analyzer.py # Semantic validator
├── code_generator.py    # Python code generator
├── employees.csv        # Sample data
├── examples/            # Example queries
│   ├── query1.sql
│   ├── query2.sql
│   └── query3.sql
└── README.md           # This file
```

## How It Works

### Phase 1: Lexical Analysis
Breaks the query into tokens:
```
SELECT → Token(SELECT)
name → Token(IDENTIFIER, 'name')
, → Token(COMMA)
...
```

### Phase 2: Parsing
Builds an Abstract Syntax Tree representing the query structure:
```
SelectQuery
├── columns: [ColumnRef(name), ColumnRef(age)]
├── from: employees.csv
├── where: BinaryOp(>)
│   ├── Identifier(age)
│   └── Number(30)
└── order_by: [OrderBy(salary, DESC)]
```

### Phase 3: Semantic Analysis
- Validates column names exist in CSV
- Checks GROUP BY constraints
- Ensures aggregate functions are used correctly
- Validates HAVING requires GROUP BY

### Phase 4: Code Generation
Generates optimized Python code:
```python
import csv

def execute_query():
    with open('employees.csv', 'r') as f:
        reader = csv.DictReader(f)
        results = []
        
        for row in reader:
            if int(row.get('age', 0)) > 30:
                result_row = {
                    'name': row.get('name', ''),
                    'age': row.get('age', '')
                }
                results.append(result_row)
        
        # Sort, limit, output...
```

## Testing

Run the example queries:

```bash
# Test query 1
python compiler.py examples/query1.sql -c employees.csv --run

# Test query 2
python compiler.py examples/query2.sql -c employees.csv --run

# Test query 3
python compiler.py examples/query3.sql -c employees.csv --run
```

## Limitations

Current limitations (potential future improvements):

- ❌ No JOIN support yet
- ❌ No subqueries
- ❌ Limited string functions
- ❌ No date/time functions
- ❌ No window functions
- ❌ Only generates Python (could add C, Java, etc.)

## Future Enhancements

Potential additions:

1. **JOIN support** - Multiple table queries
2. **Subqueries** - Nested SELECT statements
3. **More functions** - Date, time, string manipulation
4. **CTEs** - WITH clauses
5. **UNION/INTERSECT** - Set operations
6. **C code generation** - For better performance
7. **Query optimization** - Better execution plans
8. **Index support** - For faster queries

## Error Handling

The compiler provides detailed error messages:

```bash
# Lexical error
❌ Lexer error at line 1, column 5: Unexpected character: @

# Parse error
❌ Parser error at line 2, column 1: Expected FROM but got WHERE

# Semantic error
❌ Semantic errors found:
  • Unknown column: invalid_column
  • Column 'age' must appear in GROUP BY clause or be used in aggregate function
```

## Contributing

This is an educational project demonstrating compiler design principles.
Feel free to extend it with new features!

## License

Free to use for educational purposes.

## Author

Built as a demonstration of compiler design techniques including:
- Lexical analysis
- Recursive descent parsing
- Abstract Syntax Trees
- Semantic analysis
- Code generation

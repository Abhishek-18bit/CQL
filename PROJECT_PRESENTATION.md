# CSV Query Compiler
## Complete Project Presentation

Author: Abhishek Kumar  
Project Type: Compiler + Data Query Tool  
Stack: Python (standard library), HTML/CSS/JS

---

## Slide 1: Title
### CSV Query Compiler
- Compile SQL-like queries into executable Python for CSV data
- Includes CLI + Web UI + local table storage
- Demonstrates full compiler design pipeline

Speaker notes:
- This project brings SQL-like power to plain CSV files without setting up a database.
- It is also an educational compiler project covering lexer, parser, semantic analysis, and code generation.

---

## Slide 2: Problem Statement
- CSV is everywhere, but querying it usually needs:
  - manual scripts, or
  - loading into a database first
- Goal: query CSV quickly using familiar SQL-like syntax
- Bonus goal: make compiler internals visible and learnable

Speaker notes:
- The project solves both a practical data problem and a learning problem.

---

## Slide 3: Solution Overview
- Input: SQL-like query text
- Core pipeline:
  1. Lexical Analysis
  2. Parsing to AST
  3. Semantic Validation
  4. Python Code Generation
- Output:
  - generated runnable Python script
  - or immediate execution result

---

## Slide 4: Key Features
- `SELECT`, `WHERE`, `GROUP BY`, `HAVING`, `ORDER BY`, `LIMIT`, `DISTINCT`
- Aggregate functions: `COUNT`, `SUM`, `AVG`, `MIN`, `MAX`
- String functions: `UPPER`, `LOWER`
- Arithmetic and logical expressions
- Multiple statements separated by `;`
- `CREATE TABLE` and `INSERT INTO` for managed local CSV tables
- Web interface with editor, AST, tokens, results, export

---

## Slide 5: Project Structure
- `compiler.py` -> CLI entrypoint and orchestration
- `lexer.py` -> tokenization
- `parser.py` -> recursive descent parser
- `ast_nodes.py` -> AST definitions
- `semantic_analyzer.py` -> semantic checks
- `code_generator.py` -> Python code generation
- `table_store.py` -> table create/insert/source resolution
- `web_app.py` + `web/` -> local browser UI

---

## Slide 6: End-to-End Flow
1. User submits query (CLI or Web)
2. Lexer generates token stream
3. Parser builds AST statements
4. Semantic analyzer validates query against source columns/rules
5. Code generator emits Python query runner
6. Runner executes and prints CSV output
7. Results shown in terminal or web table

---

## Slide 7: Lexer Design (`lexer.py`)
- Converts characters into typed tokens
- Tracks line/column for precise errors
- Handles:
  - keywords (`SELECT`, `FROM`, ...)
  - literals (numbers, strings)
  - operators (`=`, `!=`, `<=`, ...)
  - delimiters (`(`, `)`, `,`, `;`, `.`)
  - SQL-style comments (`-- comment`)

Speaker notes:
- Lexer is strict and immediately fails on unknown characters.

---

## Slide 8: Parser Design (`parser.py`)
- Recursive descent parser
- Supports statement types:
  - `SELECT`
  - `CREATE TABLE`
  - `INSERT INTO`
- Supports script mode with many statements via semicolons
- Expression parsing respects precedence:
  - OR -> AND -> comparison -> additive -> multiplicative -> unary -> primary

---

## Slide 9: AST Model (`ast_nodes.py`)
- Dataclass-based tree structure
- Main nodes:
  - `SelectQuery`, `CreateTableQuery`, `InsertQuery`
  - `ColumnRef`, `OrderByClause`, `FunctionCall`
  - `BinaryOperation`, `UnaryOperation`, `Identifier`, `Number`, `String`
- `ast_to_string()` produces readable tree output

---

## Slide 10: Semantic Analyzer (`semantic_analyzer.py`)
- Loads CSV headers (when source known)
- Validates:
  - unknown columns
  - invalid aggregate usage
  - `HAVING` requires `GROUP BY`
  - group-by constraints for non-aggregate columns
  - global aggregate query rules without `GROUP BY`
- Produces actionable error list

---

## Slide 11: Code Generator (`code_generator.py`)
- Emits full standalone Python script
- Query execution strategies:
  - simple row-by-row selection
  - grouped aggregation with hash map
  - global aggregate without grouping
- Also applies:
  - `DISTINCT`
  - multi-key `ORDER BY`
  - `LIMIT`
  - formatted CSV-like output

---

## Slide 12: Table Storage Layer (`table_store.py`)
- Managed table location: `data/tables/`
- `CREATE TABLE`:
  - creates `<table>.csv` header file
  - creates `<table>.meta.json` schema metadata
- `INSERT INTO`:
  - validates value count
  - appends one row to CSV
- `resolve_select_source()`:
  - prefers managed tables
  - then root-level CSV files
  - guards against invalid table names/path misuse

---

## Slide 13: CLI Interface (`compiler.py`)
- Query from file or inline string
- Key flags:
  - `-q/--query`
  - `-c/--csv`
  - `-o/--output`
  - `--run`
  - `--show-ast`
  - `--show-tokens`
- Handles multi-statement scripts:
  - table statements run directly
  - select statements compile/execute per statement

---

## Slide 14: Web App (`web_app.py` + `web/app.js`)
- Local HTTP server (`127.0.0.1:8000`)
- Endpoints:
  - `GET /api/health`
  - `POST /api/run`
- UI capabilities:
  - SQL editor with highlighting + line numbers
  - CSV upload and schema inference
  - statement-wise result selector
  - tabs: Errors, Results, Tokens, AST, Generated Code
  - result filtering/sorting/pagination/export
  - saved snippets in browser local storage

---

## Slide 15: Example Query Capabilities
```sql
SELECT department, COUNT(*) AS employees, AVG(salary) AS avg_salary
FROM employees.csv
WHERE age > 30
GROUP BY department
HAVING COUNT(*) >= 2
ORDER BY avg_salary DESC
LIMIT 5;
```

What happens:
- validates schema and aggregate rules
- generates Python
- executes and prints result rows

---

## Slide 16: Error Handling
- Lexer errors: unexpected characters, unterminated strings
- Parser errors: expected token vs actual token, precise location
- Semantic errors:
  - unknown columns
  - invalid `GROUP BY` usage
  - bad aggregate context
- Web API returns structured errors with phase + line/column

---

## Slide 17: Performance Characteristics
- Compilation steps are linear in query size
- Runtime reads CSV with `csv.DictReader`
- Grouped queries use `defaultdict(list)` hash grouping
- Current behavior prioritizes correctness and readability
- Suitable for local datasets and educational/analysis workflows

---

## Slide 18: Security and Safety Notes
- No external service dependency required
- Source resolution restricts unsafe table names
- Web static serving checks path boundary under `web/`
- Generated code runs locally; user controls inputs and files

---

## Slide 19: Current Limitations
- No `JOIN` support
- No subqueries/CTEs/window functions
- Limited built-in function set
- Python-only code generation target
- Optimizer/planner phase not implemented yet

---

## Slide 20: Roadmap
- Add `JOIN` support (multi-source plans)
- Add subqueries and CTE support
- Expand string/date functions
- Improve typing and expression inference
- Add query optimization pass
- Add optional execution backends (Pandas, SQLite, DuckDB, C codegen)

---

## Slide 21: Live Demo Plan
1. Basic select:
```bash
python compiler.py -q "SELECT * FROM employees.csv LIMIT 3" --run
```
2. Aggregation:
```bash
python compiler.py -q "SELECT department, COUNT(*) c FROM employees.csv GROUP BY department ORDER BY c DESC" --run
```
3. Multi-statement table flow:
```bash
python compiler.py -q "CREATE TABLE demo_emp (id INT, name TEXT); INSERT INTO demo_emp VALUES (1, 'Aman'); SELECT * FROM demo_emp;" --run
```
4. Web UI:
```bash
python web_app.py
```

---

## Slide 22: Technical Learnings
- End-to-end compiler architecture in a practical domain
- Recursive descent parsing with precedence handling
- Semantic rule enforcement improves user trust
- Code generation can be a clean portability layer
- Bridging compiler internals with friendly UX multiplies usefulness

---

## Slide 23: Conclusion
- Project successfully combines:
  - compiler theory
  - practical CSV analytics
  - usable developer tooling (CLI + Web)
- Easy to run, easy to extend, strong learning value
- Ready for next phase: SQL feature expansion + optimization

---

## Appendix: Quick Architecture Diagram (Text)
```text
Query Input (CLI/Web)
        |
      Lexer
        |
      Parser
        |
        AST
        |
Semantic Analyzer -----> Table/CSV metadata
        |
  Python Code Generator
        |
 Generated Script
        |
   Execution Output
```


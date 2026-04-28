#!/usr/bin/env python3
"""
CSV Query Compiler - Main Entry Point
Compiles SQL-like queries for CSV files into executable Python code
"""

import argparse
import sys
from pathlib import Path

from lexer import Lexer
from parser import Parser
from semantic_analyzer import SemanticAnalyzer
from code_generator import PythonCodeGenerator
from ast_nodes import ast_to_string, CreateTableQuery, InsertQuery, SelectQuery
from table_store import create_table, insert_into, resolve_select_source


def compile_query(query_string: str, csv_file: str = None, output_file: str = None, 
                  show_ast: bool = False, show_tokens: bool = False, 
                  run_immediately: bool = False):
    """
    Compile a CSV query to Python code
    
    Args:
        query_string: The SQL-like query to compile
        csv_file: Path to CSV file (for validation)
        output_file: Path to save generated Python code
        show_ast: Print the Abstract Syntax Tree
        show_tokens: Print the token list
        run_immediately: Execute the generated code immediately
    """
    
    try:
        # Step 1: Lexical Analysis
        print("[1/4] Lexical Analysis...")
        lexer = Lexer(query_string)
        tokens = lexer.tokenize()
        
        if show_tokens:
            print("\nTokens:")
            for token in tokens:
                print(f"  {token}")
            print()
        
        print(f"[OK] Generated {len(tokens)} tokens")
        
        # Step 2: Parsing
        print("\n[2/4] Parsing...")
        parser = Parser(tokens)
        queries = parser.parse_script()
        
        if not queries:
            print("[ERROR] No statement found. Please provide at least one SQL statement.")
            return False
        
        if show_ast:
            print("\nAbstract Syntax Tree(s):")
            for i, ast in enumerate(queries, 1):
                print(f"\n-- Query {i} --")
                print(ast_to_string(ast))
            print()
        
        print(f"[OK] Built Abstract Syntax Tree for {len(queries)} query(s)")
        
        select_indices = [idx for idx, query in enumerate(queries) if isinstance(query, SelectQuery)]
        select_output_paths: dict[int, str] = {}
        if output_file and select_indices:
            out_path = Path(output_file)
            suffix = out_path.suffix or ".py"
            if len(select_indices) == 1:
                select_output_paths[select_indices[0]] = str(out_path)
            else:
                for n, stmt_idx in enumerate(select_indices, 1):
                    select_output_paths[stmt_idx] = str(out_path.with_name(f"{out_path.stem}_{n}{suffix}"))
        
        # Step 3+4: Semantic Analysis and Code Generation (per query)
        project_root = Path(__file__).resolve().parent
        for i, statement in enumerate(queries, 1):
            if len(queries) > 1:
                print(f"\n=== Query {i}/{len(queries)} ===")
            
            if isinstance(statement, CreateTableQuery):
                message = create_table(project_root, statement.table_name, statement.columns)
                print(f"[OK] {message}")
                continue
            
            if isinstance(statement, InsertQuery):
                message = insert_into(project_root, statement.table_name, statement.values)
                print(f"[OK] {message}")
                continue
            
            if not isinstance(statement, SelectQuery):
                print(f"[ERROR] Unsupported statement type: {type(statement).__name__}")
                return False
            
            try:
                resolved_csv = Path(csv_file).resolve() if csv_file else resolve_select_source(project_root, statement.from_table)
            except Exception as resolve_error:
                print(f"[ERROR] {resolve_error}")
                return False
            
            statement.from_table = resolved_csv.as_posix()
            
            print("[3/4] Semantic Analysis...")
            analyzer = SemanticAnalyzer(statement, str(resolved_csv))
            if not analyzer.analyze():
                print(f"\n[ERROR] Semantic errors found in query {i}:")
                for error in analyzer.get_errors():
                    print(f"  - {error}")
                return False
            print("[OK] Query is semantically valid")
            
            print("[4/4] Code Generation...")
            generator = PythonCodeGenerator(statement)
            python_code = generator.generate()
            print("[OK] Generated Python code")
            
            # Save or display code
            if i - 1 in select_output_paths:
                path = select_output_paths[i - 1]
                with open(path, 'w', encoding='utf-8') as f:
                    f.write(python_code)
                print(f"[OK] Saved generated code to: {path}")
            else:
                print("\n" + "=" * 70)
                title = f"Generated Python Code (Query {i})" if len(queries) > 1 else "Generated Python Code:"
                print(title)
                print("=" * 70)
                print(python_code)
                print("=" * 70)
            
            # Run immediately if requested
            if run_immediately:
                print(f"\n[RUN] Executing query {i}/{len(queries)}...\n")
                print("-" * 70)
                import csv
                from collections import defaultdict
                namespace = {
                    'csv': csv,
                    'defaultdict': defaultdict,
                    'sys': sys,
                    '__name__': '__main__'
                }
                exec(python_code, namespace)
                print("-" * 70)
        
        return True
    
    except Exception as e:
        print(f"\n[ERROR] Compilation error: {e}")
        import traceback
        traceback.print_exc()
        return False


def main():
    parser = argparse.ArgumentParser(
        description="CSV Query Compiler - Compile SQL-like queries for CSV files",
        formatter_class=argparse.RawDescriptionHelpFormatter,
        epilog="""
Examples:
  # Compile a query from a file
  python compiler.py query.sql -c data.csv -o output.py
  
  # Compile and run immediately
  python compiler.py query.sql -c data.csv --run
  
  # Compile a query directly from command line
  python compiler.py -q "SELECT * FROM data.csv WHERE age > 30" --run
  
  # Show AST and tokens
  python compiler.py query.sql --show-ast --show-tokens
        """
    )
    
    parser.add_argument(
        'query_file',
        nargs='?',
        help='File containing the query (or use -q for inline query)'
    )
    
    parser.add_argument(
        '-q', '--query',
        help='Query string (alternative to query_file)'
    )
    
    parser.add_argument(
        '-c', '--csv',
        help='CSV file path (for validation)'
    )
    
    parser.add_argument(
        '-o', '--output',
        help='Output file for generated Python code'
    )
    
    parser.add_argument(
        '--run',
        action='store_true',
        help='Execute the generated code immediately'
    )
    
    parser.add_argument(
        '--show-ast',
        action='store_true',
        help='Display the Abstract Syntax Tree'
    )
    
    parser.add_argument(
        '--show-tokens',
        action='store_true',
        help='Display the token list'
    )
    
    args = parser.parse_args()
    
    # Get query string
    if args.query:
        query_string = args.query
    elif args.query_file:
        try:
            with open(args.query_file, 'r', encoding='utf-8') as f:
                query_string = f.read()
        except FileNotFoundError:
            print(f"[ERROR] Query file not found: {args.query_file}")
            return 1
    else:
        parser.print_help()
        return 1
    
    # Compile the query
    print("CSV Query Compiler")
    print("=" * 70)
    print(f"Query: {query_string.strip()[:100]}...")
    print("=" * 70)
    
    success = compile_query(
        query_string=query_string,
        csv_file=args.csv,
        output_file=args.output,
        show_ast=args.show_ast,
        show_tokens=args.show_tokens,
        run_immediately=args.run
    )
    
    if success:
        print("\n[OK] Compilation successful!")
        return 0
    else:
        print("\n[ERROR] Compilation failed!")
        return 1


if __name__ == "__main__":
    sys.exit(main())

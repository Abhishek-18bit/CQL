#!/usr/bin/env python3
"""
CSV Query Compiler Web App
Lightweight local web server with a frontend SQL workspace.
"""

from __future__ import annotations

import csv
import io
import json
import os
import re
import subprocess
import sys
import tempfile
from dataclasses import dataclass, fields, is_dataclass
from enum import Enum
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from typing import Any
from urllib.parse import unquote

from ast_nodes import CreateTableQuery, InsertQuery, SelectQuery, ast_to_string
from code_generator import PythonCodeGenerator
from lexer import Lexer
from parser import Parser
from semantic_analyzer import SemanticAnalyzer
from table_store import create_table, insert_into, resolve_select_source


ROOT_DIR = Path(__file__).resolve().parent
WEB_DIR = ROOT_DIR / "web"


def _default_host() -> str:
    if os.getenv("HOST"):
        return os.environ["HOST"]
    if os.getenv("PORT"):
        return "0.0.0.0"
    return "127.0.0.1"


def _default_port() -> int:
    port_value = os.getenv("PORT", "8000")
    try:
        return int(port_value)
    except ValueError:
        return 8000


@dataclass
class CompilerResponse:
    ok: bool
    errors: list[dict[str, Any]]
    tokens: list[str]
    ast: str
    ast_tree: Any
    generated_code: str
    headers: list[str]
    rows: list[dict[str, str]]
    raw_output: str
    statement_count: int
    statements: list[dict[str, Any]]

    def to_json(self) -> bytes:
        return json.dumps(
            {
                "ok": self.ok,
                "errors": self.errors,
                "tokens": self.tokens,
                "ast": self.ast,
                "ast_tree": self.ast_tree,
                "generated_code": self.generated_code,
                "headers": self.headers,
                "rows": self.rows,
                "raw_output": self.raw_output,
                "statement_count": self.statement_count,
                "statements": self.statements,
            }
        ).encode("utf-8")


def _serialize_ast(node: Any) -> Any:
    """Convert AST dataclass objects to JSON-safe nested structures."""
    if is_dataclass(node):
        result: dict[str, Any] = {"__type__": node.__class__.__name__}
        for field in fields(node):
            result[field.name] = _serialize_ast(getattr(node, field.name))
        return result
    if isinstance(node, Enum):
        return node.value
    if isinstance(node, list):
        return [_serialize_ast(item) for item in node]
    if isinstance(node, tuple):
        return [_serialize_ast(item) for item in node]
    if isinstance(node, dict):
        return {str(key): _serialize_ast(value) for key, value in node.items()}
    if node is None or isinstance(node, (str, int, float, bool)):
        return node
    return str(node)


def _extract_error_position(message: str) -> tuple[int | None, int | None]:
    match = re.search(r"line\s+(\d+),\s*column\s+(\d+)", message, re.IGNORECASE)
    if not match:
        return None, None
    return int(match.group(1)), int(match.group(2))


def _build_error(phase: str, message: str) -> dict[str, Any]:
    line, column = _extract_error_position(message)
    return {
        "phase": phase,
        "message": message,
        "line": line,
        "column": column,
    }


def _parse_csv_output(stdout_text: str) -> tuple[list[str], list[dict[str, str]]]:
    lines = [line.strip() for line in stdout_text.splitlines() if line.strip()]
    if not lines:
        return [], []
    if len(lines) == 1 and lines[0] == "No results found":
        return [], []

    reader = csv.DictReader(io.StringIO("\n".join(lines)))
    if not reader.fieldnames:
        return [], []
    rows = list(reader)
    return list(reader.fieldnames), rows


def _prepare_select_source(
    temp_dir: Path, query: SelectQuery, uploaded_csv_content: str | None
) -> Path:
    if uploaded_csv_content is not None:
        source_name = Path(query.from_table).name
        if not source_name.lower().endswith(".csv"):
            source_name = f"{source_name}.csv"
        csv_target = temp_dir / source_name
        csv_target.write_text(uploaded_csv_content, encoding="utf-8")
        query.from_table = csv_target.as_posix()
        return csv_target
    
    resolved = resolve_select_source(ROOT_DIR, query.from_table)
    query.from_table = resolved.as_posix()
    return resolved


def _run_generated_python(temp_dir: Path, generated_code: str) -> tuple[str, str, int]:
    script_path = temp_dir / "generated_query.py"
    script_path.write_text(generated_code, encoding="utf-8")

    process = subprocess.run(
        [sys.executable, str(script_path)],
        cwd=temp_dir,
        capture_output=True,
        text=True,
        timeout=8,
    )
    return process.stdout, process.stderr, process.returncode


def compile_and_run_query(query_text: str, uploaded_csv_content: str | None) -> CompilerResponse:
    if not query_text.strip():
        return CompilerResponse(
            ok=False,
            errors=[_build_error("input", "Query is empty.")],
            tokens=[],
            ast="",
            ast_tree=None,
            generated_code="",
            headers=[],
            rows=[],
            raw_output="",
            statement_count=0,
            statements=[],
        )

    tokens: list[str] = []
    errors: list[dict[str, Any]] = []

    try:
        lexer = Lexer(query_text)
        token_objects = lexer.tokenize()
        tokens = [repr(token) for token in token_objects]
    except Exception as exc:
        errors.append(_build_error("lexer", str(exc)))
        return CompilerResponse(
            ok=False,
            errors=errors,
            tokens=tokens,
            ast="",
            ast_tree=None,
            generated_code="",
            headers=[],
            rows=[],
            raw_output="",
            statement_count=0,
            statements=[],
        )

    try:
        parser = Parser(token_objects)
        query_asts = parser.parse_script()
    except Exception as exc:
        errors.append(_build_error("parser", str(exc)))
        return CompilerResponse(
            ok=False,
            errors=errors,
            tokens=tokens,
            ast="",
            ast_tree=None,
            generated_code="",
            headers=[],
            rows=[],
            raw_output="",
            statement_count=0,
            statements=[],
        )
    
    if not query_asts:
        errors.append(_build_error("parser", "No query found."))
        return CompilerResponse(
            ok=False,
            errors=errors,
            tokens=tokens,
            ast="",
            ast_tree=None,
            generated_code="",
            headers=[],
            rows=[],
            raw_output="",
            statement_count=0,
            statements=[],
        )
    
    statements: list[dict[str, Any]] = []
    
    for idx, statement in enumerate(query_asts, 1):
        ast_text = ast_to_string(statement)
        ast_tree = _serialize_ast(statement)
        generated_code = ""
        statement_errors: list[dict[str, Any]] = []
        headers: list[str] = []
        rows: list[dict[str, str]] = []
        raw_output = ""
        ok = False
        
        # CREATE TABLE
        if isinstance(statement, CreateTableQuery):
            try:
                message = create_table(ROOT_DIR, statement.table_name, statement.columns)
                headers = ["status"]
                rows = [{"status": message}]
                raw_output = message
                ok = True
            except Exception as exc:
                statement_errors.append(_build_error("runtime", str(exc)))
            statements.append(
                {
                    "index": idx,
                    "ok": ok,
                    "errors": statement_errors,
                    "ast": ast_text,
                    "ast_tree": ast_tree,
                    "generated_code": generated_code,
                    "headers": headers,
                    "rows": rows,
                    "raw_output": raw_output,
                }
            )
            if not ok:
                break
            continue
        
        # INSERT INTO
        if isinstance(statement, InsertQuery):
            try:
                message = insert_into(ROOT_DIR, statement.table_name, statement.values)
                headers = ["status"]
                rows = [{"status": message}]
                raw_output = message
                ok = True
            except Exception as exc:
                statement_errors.append(_build_error("runtime", str(exc)))
            statements.append(
                {
                    "index": idx,
                    "ok": ok,
                    "errors": statement_errors,
                    "ast": ast_text,
                    "ast_tree": ast_tree,
                    "generated_code": generated_code,
                    "headers": headers,
                    "rows": rows,
                    "raw_output": raw_output,
                }
            )
            if not ok:
                break
            continue
        
        # SELECT
        if not isinstance(statement, SelectQuery):
            statement_errors.append(
                _build_error("runtime", f"Unsupported statement type: {type(statement).__name__}")
            )
            statements.append(
                {
                    "index": idx,
                    "ok": False,
                    "errors": statement_errors,
                    "ast": ast_text,
                    "ast_tree": ast_tree,
                    "generated_code": generated_code,
                    "headers": headers,
                    "rows": rows,
                    "raw_output": raw_output,
                }
            )
            break
        
        with tempfile.TemporaryDirectory(prefix="csv_query_web_") as tmp:
            temp_dir = Path(tmp)
            try:
                csv_path = _prepare_select_source(temp_dir, statement, uploaded_csv_content)
            except Exception as exc:
                statement_errors.append(_build_error("input", str(exc)))
                statements.append(
                    {
                        "index": idx,
                        "ok": False,
                        "errors": statement_errors,
                        "ast": ast_text,
                        "ast_tree": ast_tree,
                        "generated_code": generated_code,
                        "headers": headers,
                        "rows": rows,
                        "raw_output": raw_output,
                    }
                )
                break
            
            analyzer = SemanticAnalyzer(statement, str(csv_path))
            if not analyzer.analyze():
                for err in analyzer.get_errors():
                    statement_errors.append(_build_error("semantic", err))
                statements.append(
                    {
                        "index": idx,
                        "ok": False,
                        "errors": statement_errors,
                        "ast": ast_text,
                        "ast_tree": ast_tree,
                        "generated_code": generated_code,
                        "headers": headers,
                        "rows": rows,
                        "raw_output": raw_output,
                    }
                )
                break
            
            try:
                generator = PythonCodeGenerator(statement)
                generated_code = generator.generate()
            except Exception as exc:
                statement_errors.append(_build_error("codegen", str(exc)))
                statements.append(
                    {
                        "index": idx,
                        "ok": False,
                        "errors": statement_errors,
                        "ast": ast_text,
                        "ast_tree": ast_tree,
                        "generated_code": generated_code,
                        "headers": headers,
                        "rows": rows,
                        "raw_output": raw_output,
                    }
                )
                break
            
            try:
                stdout_text, stderr_text, return_code = _run_generated_python(temp_dir, generated_code)
            except subprocess.TimeoutExpired:
                statement_errors.append(_build_error("runtime", "Generated query timed out after 8 seconds."))
                statements.append(
                    {
                        "index": idx,
                        "ok": False,
                        "errors": statement_errors,
                        "ast": ast_text,
                        "ast_tree": ast_tree,
                        "generated_code": generated_code,
                        "headers": headers,
                        "rows": rows,
                        "raw_output": raw_output,
                    }
                )
                break
            except Exception as exc:
                statement_errors.append(_build_error("runtime", str(exc)))
                statements.append(
                    {
                        "index": idx,
                        "ok": False,
                        "errors": statement_errors,
                        "ast": ast_text,
                        "ast_tree": ast_tree,
                        "generated_code": generated_code,
                        "headers": headers,
                        "rows": rows,
                        "raw_output": raw_output,
                    }
                )
                break
        
        if return_code != 0:
            message = stderr_text.strip() or f"Generated script failed with exit code {return_code}."
            statement_errors.append(_build_error("runtime", message))
            raw_output = stdout_text
            statements.append(
                {
                    "index": idx,
                    "ok": False,
                    "errors": statement_errors,
                    "ast": ast_text,
                    "ast_tree": ast_tree,
                    "generated_code": generated_code,
                    "headers": headers,
                    "rows": rows,
                    "raw_output": raw_output,
                }
            )
            break
        
        raw_output = stdout_text
        headers, rows = _parse_csv_output(stdout_text)
        ok = True
        statements.append(
            {
                "index": idx,
                "ok": ok,
                "errors": statement_errors,
                "ast": ast_text,
                "ast_tree": ast_tree,
                "generated_code": generated_code,
                "headers": headers,
                "rows": rows,
                "raw_output": raw_output,
            }
        )
    
    overall_ok = len(statements) == len(query_asts) and all(stmt["ok"] for stmt in statements)
    first_statement = statements[0] if statements else None
    first_failed = next((stmt for stmt in statements if not stmt["ok"]), None)
    top_errors = first_failed["errors"] if first_failed else []
    
    if first_statement:
        ast = first_statement["ast"]
        ast_tree = first_statement["ast_tree"]
        generated_code = first_statement["generated_code"]
        headers = first_statement["headers"]
        rows = first_statement["rows"]
        raw_output = first_statement["raw_output"]
    else:
        ast = ""
        ast_tree = None
        generated_code = ""
        headers = []
        rows = []
        raw_output = ""
    
    return CompilerResponse(
        ok=overall_ok,
        errors=top_errors,
        tokens=tokens,
        ast=ast,
        ast_tree=ast_tree,
        generated_code=generated_code,
        headers=headers,
        rows=rows,
        raw_output=raw_output,
        statement_count=len(statements),
        statements=statements,
    )


class WebHandler(BaseHTTPRequestHandler):
    server_version = "CSVQueryCompilerWeb/1.0"

    def _send_json(self, payload: dict[str, Any], status: int = 200):
        body = json.dumps(payload).encode("utf-8")
        self.send_response(status)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def _serve_static(self, rel_path: str):
        requested = rel_path.lstrip("/")
        if not requested:
            requested = "index.html"

        target = (WEB_DIR / unquote(requested)).resolve()
        if not str(target).startswith(str(WEB_DIR.resolve())):
            self.send_error(403, "Forbidden")
            return
        if not target.exists() or not target.is_file():
            self.send_error(404, "Not found")
            return

        mime = "text/plain; charset=utf-8"
        if target.suffix == ".html":
            mime = "text/html; charset=utf-8"
        elif target.suffix == ".css":
            mime = "text/css; charset=utf-8"
        elif target.suffix == ".js":
            mime = "application/javascript; charset=utf-8"
        elif target.suffix == ".json":
            mime = "application/json; charset=utf-8"

        content = target.read_bytes()
        self.send_response(200)
        self.send_header("Content-Type", mime)
        self.send_header("Content-Length", str(len(content)))
        self.end_headers()
        self.wfile.write(content)

    def do_GET(self):  # noqa: N802
        if self.path == "/" or self.path.startswith("/index.html"):
            self._serve_static("index.html")
            return
        if self.path.startswith("/api/health"):
            self._send_json({"ok": True})
            return
        self._serve_static(self.path)

    def do_POST(self):  # noqa: N802
        if self.path != "/api/run":
            self._send_json({"ok": False, "error": "Unknown endpoint"}, status=404)
            return

        try:
            content_length = int(self.headers.get("Content-Length", "0"))
            raw = self.rfile.read(content_length)
            data = json.loads(raw.decode("utf-8"))
        except Exception:
            self._send_json({"ok": False, "error": "Invalid JSON payload."}, status=400)
            return

        query = str(data.get("query", ""))
        csv_content = data.get("csv_content")
        if csv_content is not None and not isinstance(csv_content, str):
            self._send_json({"ok": False, "error": "csv_content must be a string or null."}, status=400)
            return

        result = compile_and_run_query(query, csv_content)
        self.send_response(200 if result.ok else 400)
        body = result.to_json()
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)


def main():
    host = _default_host()
    port = _default_port()

    if len(sys.argv) >= 2:
        if len(sys.argv) == 2:
            try:
                port = int(sys.argv[1])
            except ValueError:
                host = sys.argv[1]
        else:
            host = sys.argv[1]
            try:
                port = int(sys.argv[2])
            except ValueError:
                print(f"Invalid port '{sys.argv[2]}', using {port}.")

    if not WEB_DIR.exists():
        raise FileNotFoundError(f"Missing web directory: {WEB_DIR}")

    server = ThreadingHTTPServer((host, port), WebHandler)
    print(f"CSV Query Web UI running on http://{host}:{port}")
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        pass
    finally:
        server.server_close()


if __name__ == "__main__":
    main()

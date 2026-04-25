#!/usr/bin/env python3
"""
CSV Query Compiler Web App
Lightweight local web server with a frontend SQL workspace.
"""

from __future__ import annotations

import csv
import io
import json
import re
import shutil
import subprocess
import sys
import tempfile
from dataclasses import dataclass
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from typing import Any
from urllib.parse import unquote

from ast_nodes import SelectQuery, ast_to_string
from code_generator import PythonCodeGenerator
from lexer import Lexer
from parser import Parser
from semantic_analyzer import SemanticAnalyzer


ROOT_DIR = Path(__file__).resolve().parent
WEB_DIR = ROOT_DIR / "web"
DEFAULT_HOST = "127.0.0.1"
DEFAULT_PORT = 8000


@dataclass
class CompilerResponse:
    ok: bool
    errors: list[dict[str, Any]]
    tokens: list[str]
    ast: str
    generated_code: str
    headers: list[str]
    rows: list[dict[str, str]]
    raw_output: str

    def to_json(self) -> bytes:
        return json.dumps(
            {
                "ok": self.ok,
                "errors": self.errors,
                "tokens": self.tokens,
                "ast": self.ast,
                "generated_code": self.generated_code,
                "headers": self.headers,
                "rows": self.rows,
                "raw_output": self.raw_output,
            }
        ).encode("utf-8")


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


def _prepare_csv_file(
    temp_dir: Path, query: SelectQuery, uploaded_csv_content: str | None
) -> Path:
    safe_from_table = Path(query.from_table).name
    query.from_table = safe_from_table
    csv_target = temp_dir / safe_from_table

    if uploaded_csv_content:
        csv_target.write_text(uploaded_csv_content, encoding="utf-8")
        return csv_target

    project_csv = ROOT_DIR / safe_from_table
    if project_csv.exists():
        shutil.copy2(project_csv, csv_target)
        return csv_target

    raise FileNotFoundError(
        f"CSV source '{safe_from_table}' was not found. Upload a CSV file or add it to the project root."
    )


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
            generated_code="",
            headers=[],
            rows=[],
            raw_output="",
        )

    tokens: list[str] = []
    ast_text = ""
    generated_code = ""
    errors: list[dict[str, Any]] = []

    try:
        lexer = Lexer(query_text)
        token_objects = lexer.tokenize()
        tokens = [repr(token) for token in token_objects]
    except Exception as exc:
        errors.append(_build_error("lexer", str(exc)))
        return CompilerResponse(False, errors, tokens, ast_text, generated_code, [], [], "")

    try:
        parser = Parser(token_objects)
        query_ast = parser.parse()
        ast_text = ast_to_string(query_ast)
    except Exception as exc:
        errors.append(_build_error("parser", str(exc)))
        return CompilerResponse(False, errors, tokens, ast_text, generated_code, [], [], "")

    with tempfile.TemporaryDirectory(prefix="csv_query_web_") as tmp:
        temp_dir = Path(tmp)
        try:
            csv_path = _prepare_csv_file(temp_dir, query_ast, uploaded_csv_content)
        except Exception as exc:
            errors.append(_build_error("input", str(exc)))
            return CompilerResponse(False, errors, tokens, ast_text, generated_code, [], [], "")

        analyzer = SemanticAnalyzer(query_ast, str(csv_path))
        if not analyzer.analyze():
            for err in analyzer.get_errors():
                errors.append(_build_error("semantic", err))
            return CompilerResponse(False, errors, tokens, ast_text, generated_code, [], [], "")

        try:
            generator = PythonCodeGenerator(query_ast)
            generated_code = generator.generate()
        except Exception as exc:
            errors.append(_build_error("codegen", str(exc)))
            return CompilerResponse(False, errors, tokens, ast_text, generated_code, [], [], "")

        try:
            stdout_text, stderr_text, return_code = _run_generated_python(temp_dir, generated_code)
        except subprocess.TimeoutExpired:
            errors.append(_build_error("runtime", "Generated query timed out after 8 seconds."))
            return CompilerResponse(False, errors, tokens, ast_text, generated_code, [], [], "")
        except Exception as exc:
            errors.append(_build_error("runtime", str(exc)))
            return CompilerResponse(False, errors, tokens, ast_text, generated_code, [], [], "")

    if return_code != 0:
        message = stderr_text.strip() or f"Generated script failed with exit code {return_code}."
        errors.append(_build_error("runtime", message))
        return CompilerResponse(False, errors, tokens, ast_text, generated_code, [], [], stdout_text)

    headers, rows = _parse_csv_output(stdout_text)
    return CompilerResponse(True, errors, tokens, ast_text, generated_code, headers, rows, stdout_text)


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
    host = DEFAULT_HOST
    port = DEFAULT_PORT

    if len(sys.argv) >= 2:
        try:
            port = int(sys.argv[1])
        except ValueError:
            print(f"Invalid port '{sys.argv[1]}', using {DEFAULT_PORT}.")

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

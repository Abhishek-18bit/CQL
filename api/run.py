from __future__ import annotations

import json
from http.server import BaseHTTPRequestHandler

from web_app import compile_and_run_query


class handler(BaseHTTPRequestHandler):
    server_version = "CSVQueryCompilerVercel/1.0"

    def _send_json(self, payload: dict, status: int = 200) -> None:
        body = json.dumps(payload).encode("utf-8")
        self.send_response(status)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def do_POST(self):  # noqa: N802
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
        self._send_json(
            json.loads(result.to_json().decode("utf-8")),
            status=200 if result.ok else 400,
        )

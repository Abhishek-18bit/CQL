"""
Table storage utilities for CREATE/INSERT/SELECT on CSV-backed tables.
"""

from __future__ import annotations

import csv
import json
import re
from pathlib import Path
from typing import Any, List

from ast_nodes import ASTNode, ColumnDefinition, Identifier, Number, String, UnaryOp, UnaryOperation


TABLE_NAME_RE = re.compile(r"^[A-Za-z_][A-Za-z0-9_]*$")


def tables_dir(project_root: Path) -> Path:
    return project_root / "data" / "tables"


def ensure_tables_dir(project_root: Path) -> Path:
    target = tables_dir(project_root)
    target.mkdir(parents=True, exist_ok=True)
    return target


def sanitize_table_name(table_name: str) -> str:
    name = table_name.strip()
    if not TABLE_NAME_RE.match(name):
        raise ValueError(
            f"Invalid table name '{table_name}'. Use letters, numbers, and underscores, "
            "and start with a letter or underscore."
        )
    return name


def table_csv_path(project_root: Path, table_name: str) -> Path:
    name = sanitize_table_name(table_name)
    return ensure_tables_dir(project_root) / f"{name}.csv"


def table_meta_path(project_root: Path, table_name: str) -> Path:
    name = sanitize_table_name(table_name)
    return ensure_tables_dir(project_root) / f"{name}.meta.json"


def create_table(project_root: Path, table_name: str, columns: List[ColumnDefinition]) -> str:
    if not columns:
        raise ValueError("CREATE TABLE requires at least one column.")
    
    csv_path = table_csv_path(project_root, table_name)
    meta_path = table_meta_path(project_root, table_name)
    if csv_path.exists() or meta_path.exists():
        raise ValueError(f"Table '{table_name}' already exists.")
    
    column_names = [col.name for col in columns]
    if len(set(column_names)) != len(column_names):
        raise ValueError("Duplicate column names are not allowed.")
    
    with open(csv_path, "w", newline="", encoding="utf-8") as f:
        writer = csv.writer(f)
        writer.writerow(column_names)
    
    meta = {
        "table": sanitize_table_name(table_name),
        "columns": [{"name": col.name, "data_type": col.data_type.upper()} for col in columns],
    }
    meta_path.write_text(json.dumps(meta, indent=2), encoding="utf-8")
    
    return f"Table '{sanitize_table_name(table_name)}' created at {csv_path}"


def _load_columns(project_root: Path, table_name: str) -> list[str]:
    csv_path = table_csv_path(project_root, table_name)
    if not csv_path.exists():
        raise ValueError(f"Table '{table_name}' does not exist.")
    
    with open(csv_path, "r", encoding="utf-8") as f:
        reader = csv.reader(f)
        headers = next(reader, None)
    
    if not headers:
        raise ValueError(f"Table '{table_name}' is corrupted: missing headers.")
    
    return headers


def _eval_literal(expr: ASTNode) -> Any:
    if isinstance(expr, Number):
        return expr.value
    if isinstance(expr, String):
        return expr.value
    if isinstance(expr, Identifier):
        if expr.name.upper() == "NULL":
            return ""
        raise ValueError(f"Unsupported INSERT value '{expr.name}'. Use literals only.")
    if isinstance(expr, UnaryOperation) and expr.op == UnaryOp.NEGATE:
        inner = _eval_literal(expr.operand)
        if isinstance(inner, (int, float)):
            return -inner
        raise ValueError("Unary minus can only be used with numbers in INSERT VALUES.")
    raise ValueError("Unsupported INSERT expression. Use numbers and strings only.")


def insert_into(project_root: Path, table_name: str, values: list[ASTNode]) -> str:
    headers = _load_columns(project_root, table_name)
    if len(values) != len(headers):
        raise ValueError(
            f"INSERT value count ({len(values)}) does not match table column count ({len(headers)})."
        )
    
    row_values = [_eval_literal(value) for value in values]
    csv_path = table_csv_path(project_root, table_name)
    with open(csv_path, "a", newline="", encoding="utf-8") as f:
        writer = csv.writer(f)
        writer.writerow(row_values)
    
    return f"1 row inserted into '{sanitize_table_name(table_name)}'"


def resolve_select_source(project_root: Path, from_table: str) -> Path:
    """
    Resolve SELECT source reference to a concrete CSV file path.
    Priority:
    1) Managed table in data/tables (for bare table names and .csv references)
    2) Project root csv files
    """
    cleaned = Path(from_table).name
    base = Path(cleaned).stem
    if not TABLE_NAME_RE.match(base):
        # Keep supporting files like employees.csv while guarding traversal.
        if Path(cleaned).suffix.lower() != ".csv":
            raise ValueError(f"Invalid FROM target '{from_table}'.")
    
    managed_candidate = table_csv_path(project_root, base)
    if managed_candidate.exists():
        return managed_candidate
    
    if cleaned.lower().endswith(".csv"):
        project_candidate = project_root / cleaned
        if project_candidate.exists():
            return project_candidate
    else:
        project_candidate = project_root / f"{cleaned}.csv"
        if project_candidate.exists():
            return project_candidate
    
    if cleaned.lower().endswith(".csv"):
        raise FileNotFoundError(
            f"CSV source '{cleaned}' was not found. Upload a CSV file, create a table, or add it to project root."
        )
    raise FileNotFoundError(
        f"Table or CSV source '{cleaned}' was not found. Create the table first or add {cleaned}.csv to project root."
    )

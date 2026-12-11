"""Inspect or compare fictional Fern Hall handoff files without a browser.

Run `python practice_handoff_audit.py inspect FILE` or
`python practice_handoff_audit.py compare EARLIER LATER`. Use `--json` for a
structured report or `--show-values` to include the recorded fictional entries.
Successful inspections and comparisons exit 0, including comparisons with
differences. Invalid inputs exit 2. A digest describes file bytes. The comparison
describes recorded fields, and the reviewer makes any substantive decision.
"""

from __future__ import annotations

import argparse
from dataclasses import dataclass
from hashlib import sha256
import json
from pathlib import Path
import sys


RECORD_TYPE = "records-intelligence.fern-hall-review-draft"
MAX_BYTES = 65536
FIELD_LIMITS = (
    ("earlier-point", 80),
    ("earlier-observation", 1500),
    ("earlier-citation", 240),
    ("later-point", 80),
    ("later-observation", 1500),
    ("later-citation", 240),
    ("remaining-uncertainty", 1500),
    ("evidence-request", 1500),
    ("handoff-owner", 120),
    ("handoff-action", 1500),
)
FIELD_NAMES = tuple(name for name, _ in FIELD_LIMITS)
# Match the browser's String.prototype.trim character set.
TRIM_CHARS = (
    "\t\n\v\f\r \u00a0\u1680\u2000\u2001\u2002\u2003\u2004\u2005"
    "\u2006\u2007\u2008\u2009\u200a\u2028\u2029\u202f\u205f\u3000\ufeff"
)


class InvalidHandoff(ValueError):
    """A fixed diagnostic for a file the audit cannot read or use."""


@dataclass(frozen=True)
class Handoff:
    digest: str
    fields: dict[str, str]


def unique_object(pairs: list[tuple[str, object]]) -> dict[str, object]:
    result = {}
    for key, value in pairs:
        if key in result:
            raise InvalidHandoff("The file repeats a JSON key.")
        result[key] = value
    return result


def reject_constant(_value: str) -> None:
    raise InvalidHandoff("The file contains a value outside the JSON format.")


def parse_handoff(raw: bytes) -> Handoff:
    if len(raw) > MAX_BYTES:
        raise InvalidHandoff("The handoff file exceeds the 65,536-byte limit.")
    try:
        record = json.loads(raw.decode("utf-8-sig"), object_pairs_hook=unique_object,
                            parse_constant=reject_constant)
    except InvalidHandoff:
        raise
    except (ValueError, RecursionError) as error:
        raise InvalidHandoff("Choose a valid UTF-8 JSON handoff file.") from error
    if not isinstance(record, dict) or record.keys() != {"recordType", "schemaVersion", "fields"}:
        raise InvalidHandoff("The file does not have the expected handoff structure.")
    version = record["schemaVersion"]
    if record["recordType"] != RECORD_TYPE or type(version) is not int or version != 1:
        raise InvalidHandoff("The file uses a different handoff type or version.")
    fields = record["fields"]
    if not isinstance(fields, dict) or fields.keys() != set(FIELD_NAMES):
        raise InvalidHandoff("The file does not contain the ten expected review fields.")
    for key, max_length in FIELD_LIMITS:
        value = fields[key]
        if (not isinstance(value, str) or not value or value != value.strip(TRIM_CHARS)
                or len(value.encode("utf-16-le", errors="surrogatepass")) // 2 > max_length):
            raise InvalidHandoff(f"The recorded {key.replace('-', ' ')} is invalid.")
    return Handoff(sha256(raw).hexdigest(), {name: fields[name] for name in FIELD_NAMES})


def read_handoff(path: Path) -> Handoff:
    try:
        if not path.is_file():
            raise InvalidHandoff("Choose an existing handoff file.")
        with path.open("rb") as source:
            raw = source.read(MAX_BYTES + 1)
    except OSError as error:
        raise InvalidHandoff("The handoff file could not be read.") from error
    return parse_handoff(raw)


class Parser(argparse.ArgumentParser):
    def error(self, _message: str) -> None:
        self.exit(2, "Use inspect FILE or compare EARLIER LATER. Use --help for options.\n")


def create_parser() -> argparse.ArgumentParser:
    parser = Parser(description=__doc__.splitlines()[0])
    commands = parser.add_subparsers(dest="command", required=True)
    inspect = commands.add_parser("inspect", help="Inspect one saved practice handoff")
    inspect.add_argument("file", type=Path)
    compare = commands.add_parser("compare", help="Compare two saved practice handoffs in order")
    compare.add_argument("earlier", type=Path)
    compare.add_argument("later", type=Path)
    compare.add_argument("--changed-only", action="store_true",
                         help="Show values for changed fields only when used with --show-values")
    for command in (inspect, compare):
        command.add_argument("--json", action="store_true", help="Output a structured report")
        command.add_argument("--show-values", action="store_true", help="Include the fictional entries")
    return parser


def report_file(path: Path, label: str) -> Handoff:
    try:
        return read_handoff(path)
    except InvalidHandoff as error:
        raise InvalidHandoff(f"{label} handoff. {error}") from error


def audit(args: argparse.Namespace) -> dict:
    if args.command == "inspect":
        handoff = report_file(args.file, "Selected")
        report = {"operation": "inspect", "file_sha256": handoff.digest, "field_count": len(FIELD_NAMES)}
        if args.show_values:
            report["fields"] = handoff.fields
        return report

    first = report_file(args.earlier, "Earlier")
    second = report_file(args.later, "Later")
    changed = [name for name in FIELD_NAMES if first.fields[name] != second.fields[name]]
    report = {
        "operation": "compare",
        "earlier_sha256": first.digest,
        "later_sha256": second.digest,
        "same_bytes": first.digest == second.digest,
        "changed_fields": changed,
    }
    if args.show_values:
        selected = changed if args.changed_only else FIELD_NAMES
        report["fields"] = {
            name: {"earlier": first.fields[name], "later": second.fields[name]} for name in selected
        }
    return report


def print_report(report: dict) -> None:
    if report["operation"] == "inspect":
        print(f"File SHA-256 {report['file_sha256']}")
        print(f"Review fields {report['field_count']}")
    else:
        print(f"Earlier file SHA-256 {report['earlier_sha256']}")
        print(f"Later file SHA-256   {report['later_sha256']}")
        print("File bytes match" if report["same_bytes"] else "File bytes differ")
        changed = report["changed_fields"]
        print(f"Recorded fields changed {len(changed)} of {len(FIELD_NAMES)}")
        for name in changed:
            print(f"  {name}")
    for name, value in report.get("fields", {}).items():
        # JSON escaping keeps terminal control characters out of the display.
        print(f"{name} {json.dumps(value, ensure_ascii=True)}")


def main(argv: list[str] | None = None) -> int:
    parser = create_parser()
    args = parser.parse_args(argv)
    if getattr(args, "changed_only", False) and not args.show_values:
        parser.error("--changed-only requires --show-values")
    try:
        report = audit(args)
    except InvalidHandoff as error:
        print(error, file=sys.stderr)
        return 2
    if args.json:
        print(json.dumps(report, ensure_ascii=True, indent=2))
    else:
        print_report(report)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())

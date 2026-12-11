"""Inspect or compare fictional Fern Hall handoff files without a browser.

Run `python practice_handoff_audit.py inspect FILE` or
`python practice_handoff_audit.py compare EARLIER LATER`. Use
`response-audit RESPONSE --primary FILE --comparison FILE` to check a saved
recipient response against separately selected handoffs. Both originals are
optional. Use `--json` for a structured report or `--show-values` to include
recorded fictional entries. Successful reports exit 0 and invalid inputs exit 2.
"""

from __future__ import annotations

import argparse
from dataclasses import dataclass
from hashlib import sha256
import json
from pathlib import Path
import re
import sys


RECORD_TYPE = "records-intelligence.fern-hall-review-draft"
MAX_BYTES = 65536
RESPONSE_TYPE = "records-intelligence.fern-hall-review-response"
MAX_RESPONSE_BYTES = 262144
FINGERPRINT_STATES = {"calculated", "not-calculated", "unavailable", "failed"}
DISPOSITIONS = {"Needs evidence", "Needs clarification", "Observation recorded"}
SHA256_HEX = re.compile(r"[0-9a-f]{64}")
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


def decode_record(raw: bytes, invalid_message: str) -> object:
    try:
        return json.loads(raw.decode("utf-8-sig"), object_pairs_hook=unique_object,
                          parse_constant=reject_constant)
    except InvalidHandoff:
        raise
    except (ValueError, RecursionError) as error:
        raise InvalidHandoff(invalid_message) from error


def canonical_text(value: object, maximum: int) -> bool:
    return (isinstance(value, str) and bool(value)
            and value == value.strip(TRIM_CHARS)
            and len(value.encode("utf-16-le", errors="surrogatepass")) // 2 <= maximum)


def handoff_fields(record: object) -> dict[str, str]:
    if not isinstance(record, dict) or record.keys() != {"recordType", "schemaVersion", "fields"}:
        raise InvalidHandoff("The file does not have the expected handoff structure.")
    version = record["schemaVersion"]
    if record["recordType"] != RECORD_TYPE or type(version) is not int or version != 1:
        raise InvalidHandoff("The file uses a different handoff type or version.")
    fields = record["fields"]
    if not isinstance(fields, dict) or fields.keys() != set(FIELD_NAMES):
        raise InvalidHandoff("The file does not contain the ten expected review fields.")
    for key, max_length in FIELD_LIMITS:
        if not canonical_text(fields[key], max_length):
            raise InvalidHandoff(f"The recorded {key.replace('-', ' ')} is invalid.")
    return {name: fields[name] for name in FIELD_NAMES}


def parse_handoff(raw: bytes) -> Handoff:
    if len(raw) > MAX_BYTES:
        raise InvalidHandoff("The handoff file exceeds the 65,536-byte limit.")
    record = decode_record(raw, "Choose a valid UTF-8 JSON handoff file.")
    return Handoff(sha256(raw).hexdigest(), handoff_fields(record))


def read_handoff(path: Path) -> Handoff:
    try:
        if not path.is_file():
            raise InvalidHandoff("Choose an existing handoff file.")
        with path.open("rb") as source:
            raw = source.read(MAX_BYTES + 1)
    except OSError as error:
        raise InvalidHandoff("The handoff file could not be read.") from error
    return parse_handoff(raw)


def response_fingerprint(value: object, has_record: bool) -> dict:
    message = "The response has an invalid recorded fingerprint."
    if not isinstance(value, dict) or value.keys() != {"state", "digest"}:
        raise InvalidHandoff(message)
    state = value["state"]
    digest = value["digest"]
    if not isinstance(state, str) or state not in FINGERPRINT_STATES:
        raise InvalidHandoff(message)
    if state == "calculated":
        if not has_record or not isinstance(digest, str) or not SHA256_HEX.fullmatch(digest):
            raise InvalidHandoff(message)
    elif digest is not None:
        raise InvalidHandoff(message)
    return {"state": state, "digest": digest}


def response_entries(entries: object, changed: list[str]) -> tuple[dict[str, dict], list[dict]]:
    if not isinstance(entries, list) or not 1 <= len(entries) <= 15:
        raise InvalidHandoff("The response has an invalid number of entries.")
    addressed = {}
    tasks = []
    for entry in entries:
        if not isinstance(entry, dict) or not canonical_text(entry.get("reference"), 240):
            raise InvalidHandoff("The response has an invalid entry or reference.")
        if entry.get("kind") == "changed-field":
            key = entry.get("fieldKey")
            disposition = entry.get("disposition")
            if (entry.keys() != {"kind", "fieldKey", "disposition", "reference"}
                    or key not in changed or key in addressed
                    or not isinstance(disposition, str) or disposition not in DISPOSITIONS):
                raise InvalidHandoff("The response has an invalid changed-field entry.")
            addressed[key] = entry
        elif entry.get("kind") == "unresolved-task":
            if (entry.keys() != {"kind", "taskId", "task", "reference"} or len(tasks) == 5
                    or entry["taskId"] != f"task-{len(tasks) + 1}"
                    or not canonical_text(entry["task"], 1500)):
                raise InvalidHandoff("The response has an invalid unresolved task.")
            tasks.append(entry)
        else:
            raise InvalidHandoff("The response contains an unsupported entry kind.")
    return addressed, tasks


def differences(first: dict[str, str], second: dict[str, str]) -> list[str]:
    return [name for name in FIELD_NAMES if first[name] != second[name]]


def audit_basis(snapshot: dict[str, str] | None, fingerprint: dict,
                original: Handoff | None) -> dict:
    changed = None
    if snapshot is None:
        fields = "not-recorded"
    elif original is None:
        fields = "missing-original"
    else:
        changed = differences(snapshot, original.fields)
        fields = "different" if changed else "match"
    state = fingerprint["state"]
    recorded = fingerprint["digest"]
    digest = original.digest if original is not None else None
    relationship = state
    if state == "calculated":
        if digest is None:
            relationship = "original-not-supplied"
        else:
            relationship = "match" if digest == recorded else "mismatch"
    return {
        "field_status": fields,
        "different_fields": changed,
        "fingerprint": {
            "recorded_state": state,
            "recorded_sha256": recorded,
            "original_sha256": digest,
            "relationship": relationship,
        },
    }


def read_response(path: Path) -> tuple[str, dict]:
    try:
        if not path.is_file():
            raise InvalidHandoff("Choose an existing response file.")
        with path.open("rb") as source:
            raw = source.read(MAX_RESPONSE_BYTES + 1)
    except OSError as error:
        raise InvalidHandoff("The response file could not be read.") from error
    if len(raw) > MAX_RESPONSE_BYTES:
        raise InvalidHandoff("The response file exceeds the 262,144-byte limit.")
    document = decode_record(raw, "Choose a valid UTF-8 JSON response file.")
    if not isinstance(document, dict) or document.keys() != {
        "recordType", "schemaVersion", "basis", "entries",
        "evidenceRequest", "handoffOwner", "handoffAction",
    }:
        raise InvalidHandoff("The file does not have the expected response structure.")
    if (document["recordType"] != RESPONSE_TYPE or type(document["schemaVersion"]) is not int
            or document["schemaVersion"] != 1):
        raise InvalidHandoff("The file uses a different response type or version.")
    for key, maximum in (("evidenceRequest", 1500), ("handoffOwner", 120), ("handoffAction", 1500)):
        if not canonical_text(document[key], maximum):
            raise InvalidHandoff("The response contains invalid handoff instructions.")
    return sha256(raw).hexdigest(), document


def audit_response(args: argparse.Namespace) -> dict:
    try:
        digest, document = read_response(args.response)
        basis = document["basis"]
        if not isinstance(basis, dict) or basis.keys() != {
            "primary", "comparison", "primaryFingerprint", "comparisonFingerprint",
        }:
            raise InvalidHandoff("The response has an invalid handoff basis.")
        primary = handoff_fields(basis["primary"])
        comparison = None if basis["comparison"] is None else handoff_fields(basis["comparison"])
        primary_fingerprint = response_fingerprint(basis["primaryFingerprint"], True)
        comparison_fingerprint = response_fingerprint(basis["comparisonFingerprint"], comparison is not None)
        changed = differences(primary, comparison) if comparison is not None else []
        addressed, tasks = response_entries(document["entries"], changed)
    except InvalidHandoff as error:
        raise InvalidHandoff(f"Saved response. {error}") from error
    if comparison is None and args.comparison is not None:
        raise InvalidHandoff("The saved response does not record a comparison handoff.")
    original_primary = report_file(args.primary, "Primary") if args.primary is not None else None
    original_comparison = report_file(args.comparison, "Comparison") if args.comparison is not None else None
    covered_keys = [name for name in changed if name in addressed]
    undecided = [name for name in changed if name not in addressed]
    report = {
        "operation": "response-audit",
        "response_sha256": digest,
        "basis": {
            "primary": audit_basis(primary, primary_fingerprint, original_primary),
            "comparison": audit_basis(comparison, comparison_fingerprint, original_comparison),
        },
        "coverage": {
            "status": "applicable" if comparison is not None else "not-applicable",
            "comparison_present": comparison is not None,
            "changed_fields": changed,
            "changed_count": len(changed),
            "addressed_fields": covered_keys,
            "addressed_count": len(covered_keys),
            "undecided_fields": undecided,
            "undecided_count": len(undecided),
            "dispositions": [
                {"field": name, "disposition": addressed[name]["disposition"] if name in addressed else "undecided"}
                for name in changed
            ],
            "unresolved_task_count": len(tasks),
            "unresolved_task_ids": [task["taskId"] for task in tasks],
        },
        "evidence_verified": False,
    }
    if args.show_values:
        report["recorded_values"] = {
            "primary": primary,
            "comparison": comparison,
            "references": {name: addressed[name]["reference"] for name in covered_keys},
            "unresolved_tasks": tasks,
            "evidence_request": document["evidenceRequest"],
            "handoff_owner": document["handoffOwner"],
            "handoff_action": document["handoffAction"],
        }
    return report


def response_json(value: object, *, indent: int | None = None) -> str:
    text = json.dumps(value, ensure_ascii=True, indent=indent)
    return text.replace("<", "\\u003c").replace(">", "\\u003e").replace("&", "\\u0026")


def print_response(report: dict) -> None:
    print(f"Saved response SHA-256 {report['response_sha256']}")
    for role, basis in report["basis"].items():
        print(f"{role.capitalize()} fields {basis['field_status']}")
        for name in basis["different_fields"] or ():
            print(f"  {name}")
        fingerprint = basis["fingerprint"]
        print(f"  Recorded fingerprint {fingerprint['recorded_state']}")
        if fingerprint["recorded_sha256"]:
            print(f"  Recorded SHA-256 {fingerprint['recorded_sha256']}")
        if fingerprint["original_sha256"]:
            print(f"  Original SHA-256 {fingerprint['original_sha256']}")
        print(f"  Fingerprint relationship {fingerprint['relationship']}")
    coverage = report["coverage"]
    if coverage["comparison_present"]:
        print(f"Changed fields {coverage['changed_count']}; addressed {coverage['addressed_count']}; "
              f"undecided {coverage['undecided_count']}")
        for entry in coverage["dispositions"]:
            print(f"  {entry['field']} {entry['disposition']}")
    else:
        print("Changed-field coverage does not apply to a primary-only response.")
    print(f"Unresolved tasks {coverage['unresolved_task_count']}")
    print("Evidence and approval were not verified.")
    for key, value in report.get("recorded_values", {}).items():
        print(f"{key.replace('_', ' ').capitalize()} {response_json(value)}")


class Parser(argparse.ArgumentParser):
    def error(self, _message: str) -> None:
        self.exit(2, "Use inspect FILE, compare EARLIER LATER or response-audit RESPONSE. "
                  "Use --help for options.\n")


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
    response = commands.add_parser("response-audit", help="Check a saved fictional recipient response")
    response.add_argument("response", type=Path)
    response.add_argument("--primary", type=Path, help="Select an original for the response's primary role")
    response.add_argument("--comparison", type=Path, help="Select an original for the comparison role")
    for command in (inspect, compare, response):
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
        report = audit_response(args) if args.command == "response-audit" else audit(args)
    except InvalidHandoff as error:
        print(error, file=sys.stderr)
        return 2
    if args.command == "response-audit":
        if args.json:
            print(response_json(report, indent=2))
        else:
            print_response(report)
    elif args.json:
        print(json.dumps(report, ensure_ascii=True, indent=2))
    else:
        print_report(report)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())

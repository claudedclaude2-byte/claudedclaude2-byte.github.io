"""Check a downloaded Fern Hall fictional practice kit using Python 3.10+.

Run: python practice_kit_check.py fern-hall-offline-practice-v3.zip
Use --expect-sha256 with an independently obtained digest to check the whole ZIP.
Use --json for a machine-readable report. Extraction is unnecessary.
Exit status 0 means success, 1 means a check failed, and 2 means invalid arguments.
"""

from __future__ import annotations

import argparse
from dataclasses import asdict, dataclass
import hashlib
import io
import json
import os
import re
import stat
import sys
import zipfile
import zlib


MAX_ARCHIVE = 16 * 1024 * 1024
MAX_TOTAL = 16 * 1024 * 1024
MAX_MEMBER = 4 * 1024 * 1024
MAX_MANIFEST = 64 * 1024
MAX_MEMBERS = 128
MAX_NAME = 200
CHUNK = 64 * 1024
MANIFEST = "SHA256SUMS.txt"
SHA256 = re.compile(r"[0-9a-fA-F]{64}", re.ASCII)
MANIFEST_LINE = re.compile(r"([0-9a-f]{64})  ([A-Za-z0-9._/-]+)", re.ASCII)
COMPONENT = re.compile(r"[A-Za-z0-9][A-Za-z0-9._-]*", re.ASCII)
DOS_DEVICE = re.compile(r"(?:CON|PRN|AUX|NUL|COM[1-9]|LPT[1-9])", re.ASCII)
COMPRESSION = {zipfile.ZIP_STORED, zipfile.ZIP_DEFLATED}
COMMON_EXERCISE_FILES = frozenset({
    "Free-Preview.pdf",
    "handoff-response-format.js",
    "handoff-return-check.html",
    "handoff-return-check.js",
    "handoff-return-format.js",
    "handoff-review.html",
    "handoff-review.js",
    "index.html",
    "pilot-handoff-walkthrough.html",
    "pilot-handoff-walkthrough.js",
    "practice_handoff_audit.py",
    "practice-quiz.html",
    "review-handoff-format.js",
    "review-worksheet.html",
    "revision-follow-up.html",
    "two-round-review.html",
    "two-round-review.js",
    "worked-handover.html",
})
EXERCISE_FILES = {
    "fern-hall-offline-practice-v1": COMMON_EXERCISE_FILES | {"OFFLINE-GUIDE.txt"},
    "fern-hall-offline-practice-v2": COMMON_EXERCISE_FILES | {
        "OFFLINE-GUIDE-v2.txt",
        "pilot-observation-sheet.html",
        "pilot-observation-sheet.js",
    },
    "fern-hall-offline-practice-v3": COMMON_EXERCISE_FILES | {
        "OFFLINE-GUIDE-v3.txt",
        "pilot-observation-sheet.html",
        "pilot-observation-sheet.js",
        "pilot-facilitator.html",
        "pilot-facilitator.js",
        "practice_kit_check.py",
    },
}

TRUST_NOTE = (
    "Internal consistency compares the payload with the manifest inside the kit. "
    "Whole-file identity depends on the source of the expected digest."
)
FRESH_COPY = "Obtain a fresh complete copy of the kit and check it again."
INTENDED_KIT = "Obtain the intended Fern Hall v1, v2 or v3 kit and check it again."
LIMIT_ACTION = "Use the published kit or a reviewed checker for a larger kit."
DIGEST_ACTION = "Compare with the digest supplied through a separate reliable channel."
ERRORS = {
    "arguments": ("Provide one archive and, optionally, a 64-character hexadecimal digest.", "See --help."),
    "unreadable": ("The selected archive could not be read as a regular file.", FRESH_COPY),
    "archive_limit": ("The archive exceeds this checker's size limit.", LIMIT_ACTION),
    "zip_invalid": ("The archive structure or stored data could not be read.", FRESH_COPY),
    "layout": ("The archive member layout differs from the supported practice kit.", INTENDED_KIT),
    "name": ("An archive member or manifest path has an unsupported spelling.", INTENDED_KIT),
    "duplicate": ("The archive contains colliding member names.", INTENDED_KIT),
    "entry_type": ("An archive entry has an unsupported type or encoding.", INTENDED_KIT),
    "payload_limit": ("The manifest or payload exceeds the checker's limits.", LIMIT_ACTION),
    "manifest": ("The internal manifest is malformed or does not cover exactly the payload.", FRESH_COPY),
    "payload_digest": ("At least one file differs from the digest in the internal manifest.", FRESH_COPY),
    "archive_digest": ("The complete ZIP differs from the expected digest.", DIGEST_ACTION),
}


class VerificationError(Exception):
    def __init__(self, code: str):
        self.code = code
        super().__init__(code)


class QuietParser(argparse.ArgumentParser):
    def error(self, message: str) -> None:
        raise VerificationError("arguments")


@dataclass
class Report:
    schema_version: int = 1
    status: str = "failed"
    profile: str | None = None
    archive_sha256: str | None = None
    expected_sha256: str | None = None
    digest_status: str = "not_requested"
    manifest_status: str = "not_checked"
    member_count: int | None = None
    payload_count: int | None = None
    verified_payload_count: int | None = None
    error_code: str | None = None
    message: str | None = None
    action: str | None = None
    trust_note: str = TRUST_NOTE

    def fail(self, code: str) -> None:
        self.error_code = code
        self.message, self.action = ERRORS[code]


def read_archive(path: str) -> bytes:
    # O_NONBLOCK permits fstat to refuse special files without waiting for a writer.
    flags = os.O_RDONLY | getattr(os, "O_BINARY", 0) | getattr(os, "O_NONBLOCK", 0)
    try:
        with os.fdopen(os.open(path, flags), "rb") as source:
            info = os.fstat(source.fileno())
            if not stat.S_ISREG(info.st_mode):
                raise VerificationError("unreadable")
            if info.st_size > MAX_ARCHIVE:
                raise VerificationError("archive_limit")
            content = source.read(MAX_ARCHIVE + 1)
    except (OSError, ValueError):
        raise VerificationError("unreadable") from None
    if len(content) > MAX_ARCHIVE:
        raise VerificationError("archive_limit")
    return content


def member_name(name: str) -> list[str]:
    parts = name.split("/")
    if (len(name) > MAX_NAME or len(parts) not in (2, 3)
            or any(not COMPONENT.fullmatch(part) or part.endswith(".")
                   or DOS_DEVICE.fullmatch(part.split(".", 1)[0].upper())
                   for part in parts)):
        raise VerificationError("name")
    return parts


def inventory(archive: zipfile.ZipFile, report: Report) -> tuple[str, dict[str, zipfile.ZipInfo]]:
    infos = archive.infolist()
    report.member_count = len(infos)
    if len(infos) > MAX_MEMBERS:
        raise VerificationError("payload_limit")
    files = {}
    folded = set()
    roots = set()
    total = 0
    for info in infos:
        name = info.filename
        if info.orig_filename != name:
            raise VerificationError("name")
        parts = member_name(name)
        roots.add(parts[0])
        if name.lower() in folded:
            raise VerificationError("duplicate")
        folded.add(name.lower())
        unix_type = stat.S_IFMT(info.external_attr >> 16) if info.create_system == 3 else 0
        if (info.is_dir() or info.external_attr & 0x410 or unix_type not in (0, stat.S_IFREG)
                or info.compress_type not in COMPRESSION or info.flag_bits & 1):
            raise VerificationError("entry_type")
        limit = MAX_MANIFEST if parts[-1] == MANIFEST else MAX_MEMBER
        total += info.file_size
        if info.file_size > limit or total > MAX_TOTAL:
            raise VerificationError("payload_limit")
        files[name] = info
    if len(roots) != 1:
        raise VerificationError("layout")
    root = roots.pop()
    if root not in EXERCISE_FILES:
        raise VerificationError("layout")
    expected = {f"{root}/{MANIFEST}", f"{root}/mark.svg"} | {
        f"{root}/expert-fee-exercise/{name}" for name in EXERCISE_FILES[root]
    }
    if files.keys() != expected:
        raise VerificationError("layout")
    report.profile = f"{root.rsplit('-', 1)[-1]}_exact_layout"
    report.payload_count = len(files) - 1
    return f"{root}/{MANIFEST}", files


def read_manifest(archive: zipfile.ZipFile, info: zipfile.ZipInfo,
                  payloads: set[str]) -> dict[str, str]:
    with archive.open(info) as source:
        raw = source.read(MAX_MANIFEST + 1)
    if len(raw) > MAX_MANIFEST:
        raise VerificationError("payload_limit")
    if len(raw) != info.file_size or not raw.endswith(b"\n"):
        raise VerificationError("manifest")
    try:
        lines = raw.decode("ascii")[:-1].split("\n")
    except UnicodeDecodeError:
        raise VerificationError("manifest") from None
    values = {}
    previous = ""
    for line in lines:
        match = MANIFEST_LINE.fullmatch(line)
        if not match:
            raise VerificationError("manifest")
        digest, name = match.groups()
        member_name(name)
        if name <= previous or name not in payloads:
            raise VerificationError("manifest")
        values[name] = digest
        previous = name
    if values.keys() != payloads:
        raise VerificationError("manifest")
    return values


def payload_digest(archive: zipfile.ZipFile, info: zipfile.ZipInfo,
                   remaining: int) -> tuple[str, int]:
    size = 0
    digest = hashlib.sha256()
    limit = min(MAX_MEMBER, remaining)
    with archive.open(info) as source:
        while chunk := source.read(min(CHUNK, limit - size + 1)):
            size += len(chunk)
            if size > limit:
                raise VerificationError("payload_limit")
            digest.update(chunk)
    if size != info.file_size:
        raise VerificationError("zip_invalid")
    return digest.hexdigest(), size


def check_zip(content: bytes, report: Report) -> None:
    try:
        with zipfile.ZipFile(io.BytesIO(content)) as archive:
            manifest, files = inventory(archive, report)
            expected = read_manifest(archive, files[manifest], set(files) - {manifest})
            remaining = MAX_TOTAL - files[manifest].file_size
            report.verified_payload_count = 0
            for name, wanted in expected.items():
                actual, size = payload_digest(archive, files[name], remaining)
                if actual != wanted:
                    raise VerificationError("payload_digest")
                report.verified_payload_count += 1
                remaining -= size
    except (zipfile.BadZipFile, UnicodeError, EOFError, RuntimeError,
            OSError, NotImplementedError, zlib.error):
        raise VerificationError("zip_invalid") from None


def verify(path: str, expected: str | None = None) -> Report:
    report = Report(expected_sha256=expected,
                    digest_status="not_checked" if expected else "not_requested")
    try:
        content = read_archive(path)
        report.archive_sha256 = hashlib.sha256(content).hexdigest()
        if expected:
            report.digest_status = "match" if report.archive_sha256 == expected else "mismatch"
        try:
            check_zip(content, report)
        except VerificationError:
            report.manifest_status = "failed"
            raise
        report.manifest_status = "consistent"
        if report.digest_status == "mismatch":
            raise VerificationError("archive_digest")
    except VerificationError as error:
        report.fail(error.code)
    else:
        report.status = "passed"
        report.message = "The practice kit agrees with its internal manifest."
    return report


def emit(report: Report, use_json: bool) -> None:
    if use_json:
        print(json.dumps(asdict(report), sort_keys=True))
        return
    print(report.message)
    if report.archive_sha256:
        print(f"ZIP SHA-256 {report.archive_sha256}")
    print(f"Expected digest {report.digest_status.replace('_', ' ')}")
    print(f"Internal manifest {report.manifest_status.replace('_', ' ')}")
    if report.verified_payload_count is not None:
        print(f"Payload files verified {report.verified_payload_count} of {report.payload_count}")
    if report.action:
        print(report.action)
    print(report.trust_note)


def main(argv: list[str] | None = None) -> int:
    args = sys.argv[1:] if argv is None else argv
    parser = QuietParser(
        description="Check a downloaded fictional Fern Hall v1, v2 or v3 ZIP.",
        epilog="The file size limit is 16 MiB. Larger or future kits may require an updated checker.",
        allow_abbrev=False,
    )
    parser.add_argument("archive", help="path to the downloaded kit")
    parser.add_argument("--expect-sha256", metavar="HEX", help="independently provided ZIP digest")
    parser.add_argument("--json", action="store_true", help="print a single JSON report")
    try:
        parsed = parser.parse_args(args)
        digest = parsed.expect_sha256
        if digest is not None and not SHA256.fullmatch(digest):
            raise VerificationError("arguments")
    except VerificationError as error:
        report = Report(status="invalid", digest_status="not_checked")
        report.fail(error.code)
        end = args.index("--") if "--" in args else len(args)
        emit(report, "--json" in args[:end])
        return 2
    report = verify(parsed.archive, digest.lower() if digest else None)
    emit(report, parsed.json)
    return 0 if report.status == "passed" else 1


if __name__ == "__main__":
    raise SystemExit(main())

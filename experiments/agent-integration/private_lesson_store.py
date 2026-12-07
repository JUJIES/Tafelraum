"""Access V1 lesson-chat objects relative to the host-owned private store."""

import errno
import fcntl
import json
import os
import re
import stat
import sys
import uuid
from contextlib import ExitStack, contextmanager

# Isolated Python omits the script directory. Load the shared helper only
# from the installed runtime (or the trusted development checkout).
sys.dont_write_bytecode = True
sys.path.append(os.path.dirname(os.path.abspath(__file__)))

from workspace_paths import INPUT, OUTPUT, absolute_directory, attributes, directory, unchanged


HISTORY_LIMIT = 64 * 1024 * 1024
CONTEXT_LIMIT = 4 * 1024 * 1024 + 4096
KEY = re.compile(r"[0-9a-f]{64}")
CONTEXT = re.compile(r"context-([0-9a-f]{64})\.json")


def invalid_path():
    return ValueError("Der private Stundenchat-Pfad wurde ausgetauscht oder ist nicht geschützt.")


def identity(info):
    return f"{info.st_dev}:{info.st_ino}"


def entry(parent, name):
    try:
        return attributes(parent, name)
    except FileNotFoundError:
        return None


def protected_directory(parent, name, create, stack):
    if create:
        try:
            os.mkdir(name, 0o700, dir_fd=parent)
        except FileExistsError:
            pass
    fd = stack.enter_context(directory(name, parent))
    info = os.fstat(fd)
    if info.st_uid != os.geteuid() or info.st_mode & 0o022:
        raise invalid_path()
    return fd


@contextmanager
def open_store(path, expected, command):
    with ExitStack() as stack:
        archive = stack.enter_context(absolute_directory(path))
        private = protected_directory(archive, "_private", command == "init", stack)
        store = protected_directory(private, "lesson-agent", command == "init", stack)
        ids = [identity(os.fstat(fd)) for fd in (archive, private, store)]
        if expected is not None and ids != expected:
            raise invalid_path()
        # Multiple helpers from the host share this lock. It is not a lock on
        # unrelated processes with the same OS identity.
        mutation = command in ("save-context", "save-history", "remove-context")
        fcntl.flock(store, fcntl.LOCK_EX if mutation else fcntl.LOCK_SH)

        def verify():
            with absolute_directory(path) as current:
                if identity(os.fstat(current)) != ids[0]:
                    raise invalid_path()
                private_now = attributes(current, "_private")
                store_now = attributes(private, "lesson-agent")
                if identity(private_now) != ids[1] or identity(store_now) != ids[2]:
                    raise invalid_path()
                for info in (private_now, store_now):
                    if info.st_mode & 0o022 or info.st_uid != os.geteuid():
                        raise invalid_path()

        verify()
        yield store, ids, verify
        verify()


def regular(info, limit):
    if not stat.S_ISREG(info.st_mode) or info.st_nlink != 1:
        raise ValueError("Private Stundenchat-Dateien müssen reguläre Dateien ohne Links sein.")
    if info.st_size > limit:
        raise ValueError("Private Stundenchat-Datei überschreitet das Größenlimit.")


def read_record(parent, name, limit):
    before = entry(parent, name)
    if before is None:
        return None
    regular(before, limit)
    with os.fdopen(os.open(name, INPUT, dir_fd=parent), "rb") as reader:
        opened = os.fstat(reader.fileno())
        regular(opened, limit)
        if not unchanged(before, opened):
            raise invalid_path()
        raw = reader.read(opened.st_size + 1)
        if (len(raw) != opened.st_size or not unchanged(opened, os.fstat(reader.fileno()))
                or not unchanged(opened, attributes(parent, name))):
            raise invalid_path()
    try:
        record = json.loads(raw.decode("utf-8"), parse_constant=invalid_constant)
    except (ValueError, RecursionError):
        raise ValueError("Ungültige private Stundenchat-Datei.") from None
    if not isinstance(record, dict):
        raise ValueError("Ungültige private Stundenchat-Datei.")
    return record


def invalid_constant(_value):
    raise ValueError("Ungültige private Stundenchat-Datei.")


def check_path(parent, name, expected):
    current = entry(parent, name)
    if expected is None:
        if current is None:
            return
    elif current is not None and unchanged(expected, current):
        return
    raise invalid_path()


def write_record(parent, name, limit, verify):
    data = sys.stdin.buffer.read(limit + 1)
    if len(data) > limit:
        raise ValueError("Private Stundenchat-Datei überschreitet das Größenlimit.")
    before = entry(parent, name)
    if before is not None:
        regular(before, limit)
    temporary = "." + uuid.uuid4().hex + ".tmp"
    with os.fdopen(os.open(temporary, OUTPUT, 0o600, dir_fd=parent), "wb") as writer:
        try:
            writer.write(data)
            writer.flush()
            written = os.fstat(writer.fileno())
            regular(written, limit)
            verify()
            check_path(parent, temporary, written)
            check_path(parent, name, before)
            os.replace(temporary, name, src_dir_fd=parent, dst_dir_fd=parent)
            current = attributes(parent, name)
            regular(current, limit)
            if not os.path.samestat(written, current):
                raise invalid_path()
        finally:
            remaining = entry(parent, temporary)
            if remaining is not None and os.path.samestat(os.fstat(writer.fileno()), remaining):
                os.unlink(temporary, dir_fd=parent)


def emit(value):
    print(json.dumps(value, separators=(",", ":"), ensure_ascii=True))


def lesson_operation(store, lesson, command, name, verify_store):
    create = command in ("save-history", "save-context")
    with ExitStack() as stack:
        try:
            selected = protected_directory(store, lesson, create, stack)
        except FileNotFoundError:
            if create:
                raise
            return
        selected_info = os.fstat(selected)

        def verify():
            verify_store()
            info = attributes(store, lesson)
            if (not os.path.samestat(selected_info, info)
                    or info.st_uid != os.geteuid() or info.st_mode & 0o022):
                raise invalid_path()

        if command == "history":
            record = read_record(selected, "chat.json", HISTORY_LIMIT)
            if record is not None:
                emit([lesson, record])
        elif command == "save-history":
            write_record(selected, "chat.json", HISTORY_LIMIT, verify)
        elif command == "list-context":
            for filename in os.listdir(selected):
                match = CONTEXT.fullmatch(filename)
                if match:
                    record = read_record(selected, filename, CONTEXT_LIMIT)
                    if record is None:
                        raise invalid_path()
                    emit([match[1], record])
        elif command == "read-context":
            record = read_record(selected, name, CONTEXT_LIMIT)
            if record is not None:
                emit(record)
        elif command == "save-context":
            record = read_record(selected, name, CONTEXT_LIMIT)
            if record is not None:
                emit(record)
            else:
                write_record(selected, name, CONTEXT_LIMIT, verify)
        elif command == "remove-context":
            before = entry(selected, name)
            if before is not None:
                regular(before, CONTEXT_LIMIT)
                verify()
                check_path(selected, name, before)
                os.unlink(name, dir_fd=selected)
        verify()


def main(path, expected, command, lesson="", key=""):
    needs_lesson = command not in ("init", "histories")
    needs_key = command in ("read-context", "save-context", "remove-context")
    if (needs_lesson and not KEY.fullmatch(lesson)) or (needs_key and not KEY.fullmatch(key)):
        raise ValueError("Unbekannte private Stundenchat-Datei.")
    with open_store(path, json.loads(expected), command) as (store, ids, verify):
        if command == "init":
            emit(ids)
        elif command == "histories":
            for name in os.listdir(store):
                if KEY.fullmatch(name):
                    lesson_operation(store, name, "history", "", verify)
        else:
            lesson_operation(store, lesson, command, f"context-{key}.json", verify)


if __name__ == "__main__":
    try:
        main(*sys.argv[1:])
    except (OSError, ValueError, RecursionError) as error:
        if isinstance(error, OSError):
            if error.errno in (errno.ENOTDIR, errno.ELOOP):
                error = "Unerwarteter Typ oder symbolischer Link im privaten Stundenchat-Pfad."
            else:
                error = "Private Stundenchat-Datei konnte nicht sicher verarbeitet werden."
        print(error, file=sys.stderr)
        sys.exit(1)

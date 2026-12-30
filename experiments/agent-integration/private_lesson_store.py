"""Access conversation records and lesson context in the host-owned private store."""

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
CONVERSATION_LIMIT = 80 * 1024 * 1024
SELECTION_LIMIT = 4096
TEMPORARY = re.compile(r"\.[0-9a-f]{32}\.tmp")
CONTEXT_LIMIT = 4 * 1024 * 1024 + 4096
KEY = re.compile(r"[0-9a-f]{64}")
CONVERSATION = re.compile(r"[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}")
UNSPECIFIED = object()
CONTEXT = re.compile(r"context-([0-9a-f]{64})\.json")
WORK_MODES = ("draft", "confirm", "prepare")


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
        if expected is not None and ids != expected[:3]:
            raise invalid_path()
        conversations = protected_directory(store, "conversations", command == "init", stack)
        ids.append(identity(os.fstat(conversations)))
        if expected is not None and ids != expected:
            raise invalid_path()
        # Multiple helpers from the host share this lock. It is not a lock on
        # unrelated processes with the same OS identity.
        mutation = command in ("save-context", "remove-context", "write-conversation",
                               "select-conversation", "order-conversations", "conversations", "collection", "work-mode",
                               "set-collection", "set-work-mode", "profile-settings")
        fcntl.flock(store, fcntl.LOCK_EX if mutation else fcntl.LOCK_SH)

        def verify():
            with absolute_directory(path) as current:
                if identity(os.fstat(current)) != ids[0]:
                    raise invalid_path()
                private_now = attributes(current, "_private")
                store_now = attributes(private, "lesson-agent")
                conversations_now = attributes(store, "conversations")
                for info, expected_id in zip((private_now, store_now, conversations_now), ids[1:]):
                    if identity(info) != expected_id or info.st_mode & 0o022 or info.st_uid != os.geteuid():
                        raise invalid_path()

        verify()
        yield store, conversations, ids, verify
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


def write_record(parent, name, limit, verify, data, expected=UNSPECIFIED):
    if len(data) > limit:
        raise ValueError("Private Stundenchat-Datei überschreitet das Größenlimit.")
    before = entry(parent, name) if expected is UNSPECIFIED else expected
    if before is not None:
        regular(before, limit)
    temporary = "." + uuid.uuid4().hex + ".tmp"
    with os.fdopen(os.open(temporary, OUTPUT, 0o600, dir_fd=parent), "wb") as writer:
        try:
            writer.write(data)
            writer.flush()
            os.fsync(writer.fileno())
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
    create = command == "save-context"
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
        elif command in ("list-context", "has-context"):
            found = False
            for filename in os.listdir(selected):
                match = CONTEXT.fullmatch(filename)
                if match:
                    if command == "has-context":
                        found = True
                        break
                    record = read_record(selected, filename, CONTEXT_LIMIT)
                    if record is None:
                        raise invalid_path()
                    emit([match[1], record])
            if command == "has-context":
                verify()
                return found
        elif command == "read-context":
            record = read_record(selected, name, CONTEXT_LIMIT)
            if record is not None:
                emit(record)
        elif command == "save-context":
            record = read_record(selected, name, CONTEXT_LIMIT)
            if record is not None:
                emit(record)
            else:
                write_record(selected, name, CONTEXT_LIMIT, verify, sys.stdin.buffer.read(CONTEXT_LIMIT + 1))
        elif command == "remove-context":
            before = entry(selected, name)
            if before is not None:
                regular(before, CONTEXT_LIMIT)
                verify()
                check_path(selected, name, before)
                os.unlink(name, dir_fd=selected)
        verify()


def legacy_histories(store, verify):
    for name in sorted(os.listdir(store)):
        if KEY.fullmatch(name):
            try:
                lesson_operation(store, name, "history", "", verify)
            except (OSError, ValueError):
                verify()  # A changed root is a store failure, not a bad neighbour.
                emit([name, None])


def conversation_names(parent):
    return [filename for filename in os.listdir(parent)
            if filename.endswith(".json") and CONVERSATION.fullmatch(filename[:-5])]


def conversation_records(parent, verify):
    for filename in os.listdir(parent):
        if TEMPORARY.fullmatch(filename):
            before = entry(parent, filename)
            if before is not None and stat.S_ISREG(before.st_mode) and before.st_nlink == 1:
                verify()
                check_path(parent, filename, before)
                os.unlink(filename, dir_fd=parent)
        elif filename.endswith(".json") and CONVERSATION.fullmatch(filename[:-5]):
            record = read_record(parent, filename, CONVERSATION_LIMIT)
            if record is None:
                raise invalid_path()
            emit([filename[:-5], record])


def read_input(limit):
    data = sys.stdin.buffer.read(limit + 1)
    if len(data) > limit:
        raise ValueError("Private Stundenchat-Datei überschreitet das Größenlimit.")
    return data, json.loads(data, parse_constant=invalid_constant)


def write_conversation(parent, name, expectation, verify):
    if expectation == "initial" and conversation_names(parent):
        emit({"conflict": True, "record": None})
        return
    expected = None if expectation == "initial" else expectation
    filename = name + ".json"
    before = entry(parent, filename)
    current = read_record(parent, filename, CONVERSATION_LIMIT)
    check_path(parent, filename, before)
    if current is None:
        matches = expected is None
    else:
        matches = (current.get("status") != "purged" and
                   [current.get("revision"), current.get("draftVersion")] == expected)
    if not matches:
        emit({"conflict": True, "record": current})
        return
    data, record = read_input(CONVERSATION_LIMIT)
    if not isinstance(record, dict) or record.get("schemaVersion") != 2 or record.get("id") != name:
        raise ValueError("Ungültiger privater Gesprächsdatensatz.")
    write_record(parent, filename, CONVERSATION_LIMIT, verify, data, expected=before)
    emit({"conflict": False})


def profile_access(command, profile, expected, verify, request):
    scope = request.get("scope") if isinstance(request, dict) else None
    if not isinstance(scope, str) or not KEY.fullmatch(scope):
        raise invalid_path()
    with absolute_directory(profile) as folder:
        info = os.fstat(folder)
        if identity(info) != expected or info.st_uid != os.geteuid() or info.st_mode & 0o022:
            raise invalid_path()

        def verify_profile():
            verify()
            with absolute_directory(profile) as current:
                if not os.path.samestat(info, os.fstat(current)):
                    raise invalid_path()

        work = command in ("work-mode", "set-work-mode")
        prefix = "work-mode-" if work else "collection-"
        filename = prefix + scope + ".json"
        # Pin even the default on first use. A later mount must never revive
        # a legacy grant after revocation or a first lookup without consent.
        if entry(folder, filename) is None and command != "set-collection":
            legacy = request.get("legacyScope")
            if not isinstance(legacy, str) or not KEY.fullmatch(legacy):
                raise invalid_path()
            old = read_record(folder, prefix + legacy + ".json", SELECTION_LIMIT)
            value = {"version": 1, "scope": scope}
            if work:
                value["mode"] = checked_mode(old, legacy)
            else:
                value["read"] = collection_allowed(old, legacy)
            write_record(folder, filename, SELECTION_LIMIT, verify_profile, json.dumps(value).encode(), expected=None)
            os.fsync(folder)
        if work:
            return work_mode_access(command, folder, scope, request, verify_profile)
        return collection_access(command, folder, scope, request, verify_profile)


def collection_allowed(record, scope):
    return (record == {"version": 1, "scope": scope, "read": True}
            and type(record["version"]) is int and record["read"] is True)


def collection_access(command, folder, scope, request, verify):
    filename = "collection-" + scope + ".json"
    if command == "set-collection":
        granted = request.get("granted")
        if not isinstance(granted, bool):
            raise invalid_path()
        data = json.dumps({"version": 1, "scope": scope, "read": granted}).encode()
        write_record(folder, filename, SELECTION_LIMIT, verify, data)
        os.fsync(folder)
    record = read_record(folder, filename, SELECTION_LIMIT)
    verify()
    return collection_allowed(record, scope)


def checked_mode(record, scope):
    mode = "confirm"
    if record is not None:
        mode = record.get("mode")
        if (mode not in WORK_MODES or type(record.get("version")) is not int
                or record != {"version": 1, "scope": scope, "mode": mode}):
            raise ValueError("Ungültige private Einstellung für den Arbeitsmodus.")
    return mode


def work_mode_access(command, folder, scope, request, verify):
    filename = "work-mode-" + scope + ".json"
    before = entry(folder, filename)
    record = read_record(folder, filename, SELECTION_LIMIT)
    check_path(folder, filename, before)
    verify()
    mode = checked_mode(record, scope)
    if command == "set-work-mode":
        desired, expected = request.get("mode"), request.get("expectedMode")
        if desired not in WORK_MODES or expected not in WORK_MODES:
            raise ValueError("Ungültiger Arbeitsmodus.")
        if expected != mode:
            return False
        if desired != mode:
            data = json.dumps({"version": 1, "scope": scope, "mode": desired}).encode()
            write_record(folder, filename, SELECTION_LIMIT, verify, data, expected=before)
            os.fsync(folder)
            mode = desired
    verify()
    return mode


def checked_order(ids):
    if (not isinstance(ids, list)
            or not all(isinstance(item, str) and CONVERSATION.fullmatch(item) for item in ids)
            or len(set(ids)) != len(ids)):
        raise ValueError("Ungültige Gesprächsreihenfolge.")
    return ids


def profile_values(command, profile, profile_id, verify, request):
    if command == "profile-settings":
        # Both reads may pin a legacy setting. Only return the complete pair.
        return [profile_access("collection", profile, profile_id, verify, request.get("collection")),
                profile_access("work-mode", profile, profile_id, verify, request.get("workMode"))]
    return [profile_access(command, profile, profile_id, verify, request)]


def read_profiles(path, expected, profile, profile_id):
    while True:
        line = sys.stdin.buffer.readline(SELECTION_LIMIT + 1)
        if not line:
            return
        if len(line) > SELECTION_LIMIT or not line.endswith(b"\n"):
            raise invalid_path()
        message = json.loads(line, parse_constant=invalid_constant)
        if not isinstance(message, list) or len(message) != 3:
            raise invalid_path()
        seq, command, request = message
        if (type(seq) is not int or command not in ("profile-settings", "collection", "work-mode", "has-context")
                or not isinstance(request, dict)):
            raise invalid_path()
        # Verify again and release every descriptor and lock before replying.
        with open_store(path, expected, command) as (store, _, _, verify):
            if command == "has-context":
                lesson = request.get("lesson")
                if not isinstance(lesson, str) or not KEY.fullmatch(lesson):
                    raise invalid_path()
                values = [bool(lesson_operation(store, lesson, command, "", verify))]
            else:
                values = profile_values(command, profile, profile_id, verify, request)
        emit([seq, values])
        sys.stdout.flush()
        del line, message, request, values, verify


def main(path, expected, command, name="", key=""):
    if command == "read-profiles":
        return read_profiles(path, json.loads(expected), name, key)
    context_commands = ("list-context", "read-context", "save-context", "remove-context")
    if command in context_commands and (not KEY.fullmatch(name) or
            (command != "list-context" and not KEY.fullmatch(key))):
        raise ValueError("Unbekannte private Stundenchat-Datei.")
    if command in ("select-conversation", "write-conversation") and not CONVERSATION.fullmatch(name):
        raise ValueError("Ungültige private Gesprächs-ID.")
    with open_store(path, json.loads(expected), command) as (store, conversations, ids, verify):
        if command == "init":
            emit(ids)
        elif command in ("collection", "set-collection", "work-mode", "set-work-mode", "profile-settings"):
            _, request = read_input(SELECTION_LIMIT)
            for value in profile_values(command, name, key, verify, request):
                emit(value)
        elif command == "histories":
            legacy_histories(store, verify)
        elif command == "conversations":
            conversation_records(conversations, verify)
        elif command == "read-conversations":
            _, names = read_input(HISTORY_LIMIT)
            if not isinstance(names, list) or not all(isinstance(item, str) and CONVERSATION.fullmatch(item) for item in names):
                raise ValueError("Ungültige private Gesprächs-ID.")
            for name in names:
                record = read_record(conversations, name + ".json", CONVERSATION_LIMIT)
                if record is not None:
                    emit([name, record])
        elif command in ("selection", "order-conversations"):
            record = read_record(conversations, "order.json", HISTORY_LIMIT)
            ids = checked_order(record.get("ids")) if record is not None else []
            if command == "selection":
                selected = read_record(conversations, "selection.json", SELECTION_LIMIT)
                emit({"selection": selected, "order": ids})
            else:
                _, change = read_input(HISTORY_LIMIT)
                if ids != change["previous"]:
                    emit(False)
                    return
                data = json.dumps({"schemaVersion": 1, "ids": checked_order(change["ids"])}).encode()
                write_record(conversations, "order.json", HISTORY_LIMIT, verify, data)
                emit(True)
        elif command == "select-conversation":
            record = read_record(conversations, name + ".json", CONVERSATION_LIMIT)
            if record is None or record.get("status") == "purged":
                raise ValueError("Dieses Gespräch ist nicht vorhanden.")
            data = (json.dumps({"schemaVersion": 2, "id": name}) + "\n").encode()
            write_record(conversations, "selection.json", SELECTION_LIMIT, verify, data)
        elif command == "write-conversation":
            write_conversation(conversations, name, json.loads(key), verify)
        elif command in context_commands:
            lesson_operation(store, name, command, f"context-{key}.json", verify)
        else:
            raise ValueError("Unbekannte private Stundenchat-Operation.")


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

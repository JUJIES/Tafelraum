"""Copy experiment material without resolving a child through a pathname twice."""

import errno
import hashlib
import os
import signal
import stat
import sys
from contextlib import ExitStack, contextmanager


# Isolated Python omits the script directory. Load the shared helper only
# from the installed runtime (or the trusted development checkout).
sys.dont_write_bytecode = True
sys.path.append(os.path.dirname(os.path.abspath(__file__)))

from workspace_paths import (INPUT, OUTPUT, absolute_directory, attributes,
                             descend, directory, unchanged)


CHUNK = 1024 * 1024


class Budget:
    def __init__(self, max_files, max_bytes):
        self.digest = hashlib.sha256()
        self.files = max_files
        self.bytes = max_bytes
        self.directories = 2048

    def include(self, kind, name):
        encoded = os.fsencode(name)
        self.digest.update(kind + len(encoded).to_bytes(4, "big") + encoded)

    def file(self, size):
        self.files -= 1
        self.bytes -= size
        if self.files < 0 or self.bytes < 0:
            raise ValueError("Materialquelle überschreitet das Kopierbudget.")

    def folder(self, depth):
        self.directories -= 1
        if self.directories < 0 or depth > 64:
            raise ValueError("Materialquelle enthält zu viele oder zu tief verschachtelte Verzeichnisse.")


def copy_file(source, destination, name, before, budget):
    if stat.S_ISLNK(before.st_mode):
        raise ValueError("Symbolische Links sind in Materialquellen nicht erlaubt.")
    if not stat.S_ISREG(before.st_mode) or before.st_nlink != 1:
        raise ValueError("Materialquellen dürfen nur reguläre Dateien ohne Hardlinks enthalten.")
    budget.file(before.st_size)
    with os.fdopen(os.open(name, INPUT, dir_fd=source), "rb") as reader:
        if not unchanged(before, os.fstat(reader.fileno())):
            raise ValueError("Die Quelldatei wurde vor der Kopie geändert.")
        budget.include(b"F", name)
        budget.digest.update(before.st_size.to_bytes(8, "big"))
        with ExitStack() as stack:
            if destination is not None:
                fd = os.open(name, OUTPUT, 0o600, dir_fd=destination)
                writer = stack.enter_context(os.fdopen(fd, "wb"))
            remaining = before.st_size
            while remaining:
                chunk = reader.read(min(remaining, CHUNK))
                if not chunk:
                    break
                budget.digest.update(chunk)
                if destination is not None:
                    writer.write(chunk)
                remaining -= len(chunk)
            if remaining or not unchanged(before, os.fstat(reader.fileno())):
                raise ValueError("Die Quelldatei wurde während der Kopie geändert.")


def copy_folder(source, destination, before, budget, depth):
    budget.folder(depth)
    if not unchanged(before, os.fstat(source)):
        raise ValueError("Das Quellverzeichnis wurde vor der Kopie geändert.")
    with os.scandir(source) as entries:
        for entry in sorted(entries, key=lambda item: item.name):
            name = entry.name
            info = attributes(source, name)
            if stat.S_ISDIR(info.st_mode):
                budget.include(b"D", name)
                with directory(name, source) as child, ExitStack() as stack:
                    output = stack.enter_context(created_directory(destination, name)) if destination is not None else None
                    copy_folder(child, output, info, budget, depth + 1)
                budget.digest.update(b"E")
            else:
                copy_file(source, destination, name, info, budget)
    if not unchanged(before, os.fstat(source)):
        raise ValueError("Das Quellverzeichnis wurde während der Kopie geändert.")


def clear_directory(fd):
    for name in os.listdir(fd):
        info = attributes(fd, name)
        if stat.S_ISDIR(info.st_mode):
            with directory(name, fd) as child:
                if not os.path.samestat(info, os.fstat(child)):
                    continue
                clear_directory(child)
            if os.path.samestat(info, attributes(fd, name)):
                os.rmdir(name, dir_fd=fd)
        else:
            os.unlink(name, dir_fd=fd)


@contextmanager
def created_directory(parent, name):
    os.mkdir(name, 0o700, dir_fd=parent)
    expected = attributes(parent, name)
    with directory(name, parent) as fd:
        if not os.path.samestat(expected, os.fstat(fd)):
            raise ValueError("Das Zielverzeichnis wurde vor der Kopie ausgetauscht.")
        try:
            yield fd
            if not os.path.samestat(expected, attributes(parent, name)):
                raise ValueError("Das Zielverzeichnis wurde während der Kopie ausgetauscht.")
        except BaseException:
            clear_directory(fd)
            if os.path.samestat(expected, attributes(parent, name)):
                os.rmdir(name, dir_fd=parent)
            raise


def copy(source_root, source_path, destination_root, outer, kind, budget):
    parts = source_path.split("/")
    if any(part in ("", ".", "..") for part in parts) or "/" in outer or outer in (".", ".."):
        raise ValueError("Ungültiger relativer Materialpfad.")
    name = parts[-1]
    with absolute_directory(source_root) as root, descend(root, parts[:-1]) as source, ExitStack() as targets:
        destination = targets.enter_context(absolute_directory(destination_root)) if destination_root else None
        info = attributes(source, name)
        if stat.S_ISLNK(info.st_mode):
            raise ValueError("Symbolische Links sind in Materialquellen nicht erlaubt.")

        def verify_destination():
            # The copy used the pinned directory even if its pathname was swapped.
            # Reject the result if that pathname now identifies a different directory.
            with absolute_directory(destination_root) as current:
                if not os.path.samestat(os.fstat(current), os.fstat(destination)):
                    raise ValueError("Das Zielverzeichnis wurde während der Kopie ausgetauscht.")

        with ExitStack() as stack:
            output = stack.enter_context(created_directory(destination, outer)) if outer else destination
            if kind == "file":
                copy_file(source, output, name, info, budget)
            else:
                if not stat.S_ISDIR(info.st_mode):
                    raise ValueError("Wähle den relativen Paketordner mit manifest.json statt einer Einzeldatei.")
                child = stack.enter_context(directory(name, source))
                package = stack.enter_context(created_directory(output, name)) if output is not None else None
                copy_folder(child, package, info, budget, 0)
            if destination is not None:
                verify_destination()
            if not unchanged(info, attributes(source, name)):
                raise ValueError("Die Quelle wurde während des Lesens ausgetauscht.")



def publish(staging, name, workspace, device, inode):
    if "/" in name or not name.startswith("media-") or not name.endswith((".png", ".wav")):
        raise ValueError("Ungültiger Medienname.")
    with absolute_directory(staging) as source, absolute_directory(workspace) as target:
        current = os.fstat(target)
        if (current.st_dev, current.st_ino) != (int(device), int(inode)):
            raise ValueError("Arbeitsverzeichnis wurde ausgetauscht.")
        original = attributes(source, name)
        if not stat.S_ISREG(original.st_mode) or original.st_nlink != 1:
            raise ValueError("Unerwartete Mediendatei.")
        os.link(name, name, src_dir_fd=source, dst_dir_fd=target, follow_symlinks=False)
        os.unlink(name, dir_fd=source)
        if not os.path.samestat(original, attributes(target, name)):
            raise ValueError("Mediendatei wurde ausgetauscht.")


def cancel(_signum, _frame):
    raise InterruptedError("Materialkopie abgebrochen.")


if __name__ == "__main__":
    signal.signal(signal.SIGTERM, cancel)
    if sys.argv[1] == "--publish":
        publish(*sys.argv[2:])
        sys.exit(0)
    source_root, source_path, destination_root, outer, kind, max_files, max_bytes = sys.argv[1:]
    try:
        budget = Budget(int(max_files), int(max_bytes))
        copy(source_root, source_path, destination_root, outer, kind, budget)
        print("h:" + budget.digest.hexdigest())
    except (OSError, ValueError) as error:
        if isinstance(error, OSError) and error.errno in (errno.ENOTDIR, errno.ELOOP):
            error = "Unerwarteter Typ oder symbolischer Link im Materialpfad. Symbolische Links sind nicht erlaubt."
        print(error, file=sys.stderr)
        sys.exit(1)

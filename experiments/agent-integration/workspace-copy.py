"""Copy experiment material without resolving a child through a pathname twice."""

import errno
import os
import signal
import stat
import sys
from contextlib import ExitStack, contextmanager


DIRECTORY = os.O_RDONLY | os.O_DIRECTORY | os.O_NOFOLLOW
INPUT = os.O_RDONLY | os.O_NOFOLLOW | os.O_NONBLOCK
OUTPUT = os.O_WRONLY | os.O_CREAT | os.O_EXCL | os.O_NOFOLLOW
CHUNK = 1024 * 1024


@contextmanager
def directory(name, parent=None):
    fd = os.open(name, DIRECTORY, dir_fd=parent)
    try:
        yield fd
    finally:
        os.close(fd)


@contextmanager
def descend(parent, parts):
    fd = os.dup(parent)
    try:
        for name in parts:
            child = os.open(name, DIRECTORY, dir_fd=fd)
            os.close(fd)
            fd = child
        yield fd
    finally:
        os.close(fd)


@contextmanager
def absolute_directory(path):
    parts = path.split("/") if path != "/" else [""]
    if parts[0] != "" or any(part in ("", ".", "..") for part in parts[1:]):
        raise ValueError("Materialwurzeln müssen absolute, kanonische Pfade sein.")
    with directory("/") as root, descend(root, parts[1:]) as selected:
        yield selected


def attributes(parent, name):
    return os.stat(name, dir_fd=parent, follow_symlinks=False)


def unchanged(before, after):
    return (os.path.samestat(before, after) and before.st_mtime_ns == after.st_mtime_ns
            and before.st_ctime_ns == after.st_ctime_ns and before.st_size == after.st_size
            and before.st_nlink == after.st_nlink)


class Budget:
    def __init__(self, max_files, max_bytes):
        self.files = max_files
        self.bytes = max_bytes
        self.directories = 2048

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
        fd = os.open(name, OUTPUT, 0o600, dir_fd=destination)
        with os.fdopen(fd, "wb") as writer:
            remaining = before.st_size
            while remaining:
                chunk = reader.read(min(remaining, CHUNK))
                if not chunk:
                    break
                writer.write(chunk)
                remaining -= len(chunk)
            if remaining or not unchanged(before, os.fstat(reader.fileno())):
                raise ValueError("Die Quelldatei wurde während der Kopie geändert.")


def copy_folder(source, destination, before, budget, depth):
    budget.folder(depth)
    if not unchanged(before, os.fstat(source)):
        raise ValueError("Das Quellverzeichnis wurde vor der Kopie geändert.")
    with os.scandir(source) as entries:
        for entry in entries:
            name = entry.name
            info = attributes(source, name)
            if stat.S_ISDIR(info.st_mode):
                with directory(name, source) as child, created_directory(destination, name) as output:
                    copy_folder(child, output, info, budget, depth + 1)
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
    with absolute_directory(source_root) as root, descend(root, parts[:-1]) as source, \
            absolute_directory(destination_root) as destination:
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
                child = stack.enter_context(directory(name, source))
                package = stack.enter_context(created_directory(output, name))
                copy_folder(child, package, info, budget, 0)
            verify_destination()



def cancel(_signum, _frame):
    raise InterruptedError("Materialkopie abgebrochen.")


if __name__ == "__main__":
    signal.signal(signal.SIGTERM, cancel)
    source_root, source_path, destination_root, outer, kind, max_files, max_bytes = sys.argv[1:]
    try:
        copy(source_root, source_path, destination_root, outer, kind, Budget(int(max_files), int(max_bytes)))
    except (OSError, ValueError) as error:
        if isinstance(error, OSError) and error.errno in (errno.ENOTDIR, errno.ELOOP):
            error = "Unerwarteter Typ oder symbolischer Link im Materialpfad. Symbolische Links sind nicht erlaubt."
        print(error, file=sys.stderr)
        sys.exit(1)

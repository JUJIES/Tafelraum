"""Descriptor-relative paths for the optional POSIX agent runtime."""

import os
from contextlib import contextmanager


DIRECTORY = os.O_RDONLY | os.O_DIRECTORY | os.O_NOFOLLOW
INPUT = os.O_RDONLY | os.O_NOFOLLOW | os.O_NONBLOCK
OUTPUT = os.O_WRONLY | os.O_CREAT | os.O_EXCL | os.O_NOFOLLOW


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

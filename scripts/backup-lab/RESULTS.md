# Backup lab measurements · 2027-01-01

Local macOS arm64, internal disk, Rust 1.93 release build, Node 24.
Public development working tree based on
`d9ae79ed41ec5b70fe6147ed55676bca8d9f6f45`. Synthetic data only.
Run the [lab commands](README.md) to repeat. Some tests ran concurrently.
These measure the worker, not a packaged desktop application.

Times in seconds, median (worst) for repeated cases. Hold time covers
checking and reading the source up to releasing the cooperative lock.
Backup includes independent verification before publication. Restore
includes extracting and verifying the chosen file, saving and verifying
the destination and switching directories. RSS is the largest measured
resident set of the Rust worker, excluding the Node processes.

| Fixture | Runs | Write pause | Backup | Restore | Peak MiB |
| --- | ---: | ---: | ---: | ---: | ---: |
| Small lesson with notes, chat fixture and PDF | 5 | 0.235 (0.272) | 0.426 (0.543) | 0.732 (1.115) | 133 |
| 5,000 catalogue rows, one populated lesson | 5 | 0.339 (0.719) | 0.536 (0.991) | 0.872 (1.347) | 133 |
| 128 MiB random bytes | 5 | 0.864 (1.578) | 1.426 (2.247) | 1.298 (1.367) | 133 |
| 1 GiB random bytes | 5 | 5.186 (7.782) | 8.630 (14.647) | 5.162 (5.692) | 132 |
| 5 GiB zero-filled sparse source | 1 | 16.223 | 28.858 | 35.486 | 132 |
| 100,000 small history files | 1 | 10.754 | 11.639 | 10.703 | 266 |
| 1 GiB over an existing 1 GiB | 1 | 5.096 | 8.972 | 20.872 | 132 |

The 5 GiB source exercises ZIP64 entry size and SHA-256 comparison of
restored bytes. Its encrypted output was about 5 MiB. It does not measure
the throughput of a multi-gigabyte movie. The catalogue case scales rows
while keeping media fixed. The random files exercise the stored-media path.
The one-off replacement run includes an encrypted second copy of the old
1 GiB destination and keeps the old directory as well.

The initial small-file implementation spent 30.798 s on backup including
9.222 s holding the source. Its restore was cancelled after observing about
150 files/s. Removing a redundant buffered reader above the age stream
reduced repeated decryption on seeks. Each restored file now requests a
filesystem sync, followed by directory syncs and a full flush of the staged
tree before switching. Both changes were measured together. This does
not establish power-loss safety.

All 22 Node scenarios and two Rust unit tests passed. The scenarios kill
the worker during creation, extraction, publication, activation and rollback.
The test harness reopens the desktop API, checks file content and permissions,
tries stale generations and concurrent writers, and opens an independent
rescue copy in another synthetic profile. Disk exhaustion uses a quota
override. Removing a temporary file simulates losing the destination.
No physical disconnection, power cut, desktop UI or live provider was tested.

## APFS experiment · 2027-01-02

Paired runs alternate order on identical source data. The median (worst)
reports lock duration in milliseconds and end-to-end backup in seconds.
Each output was verified. The last of each pair was restored. The workload
included overlapping tests, builds and variable disk pressure. Use the
paired hold times as directional evidence. Absolute throughput varies
substantially and cannot be compared directly to the previous table.

| Fixture | Pairs | Direct hold ms | Clone hold ms | Direct total s | Clone total s |
| --- | ---: | ---: | ---: | ---: | ---: |
| Small lesson | 5 | 339.1 (348.4) | 4.1 (4.9) | 0.64 (0.65) | 0.63 (0.65) |
| 5,000 catalogue rows, one populated | 5 | 499.8 (2171.0) | 3.7 (7.7) | 0.77 (2.74) | 0.77 (4.41) |
| 128 MiB random | 5 | 3433.0 (4981.7) | 7.5 (13.0) | 6.41 (8.56) | 5.32 (9.53) |
| 1 GiB random | 3 | 12468.2 (29911.9) | 5.1 (22.1) | 20.27 (34.29) | 18.73 (20.40) |
| 100,000 small history entries | 1 | 11013.6 | 21096.3 | 11.79 | 58.36 |
| 100 populated lessons incl. 128 MiB random | 3 | 1048.2 (1229.3) | 244.3 (250.2) | 1.80 (2.36) | 2.41 (2.52) |

The mixed case ran separately after the other measurements. It contains
100 lessons with a board and PDF each, 99 sets of eight history files and
one 128 MiB random media fixture. The catalogue-only measurements predate
the harness change assigning each generated row its own material basis.
The many-file case is one pair. No production threshold follows from it.

29 Node scenarios and two Rust unit tests passed, including seven clone
scenarios. Later writes, removals and new history records stayed outside
the detached backup. Killing the worker at four stages and then invoking
recovery removed private clone scratch in healthy sandboxes. A separate
review found [integration blockers](README.md#boundaries-before-deployment-of-live-replacement).
These tests exercise a cooperative file lock, not UI frame latency.

## Recovery and automatic selection · 2027-01-02

Same development base. Before and after use separate runs. Each row is
the median of three alternating pairs except the 1 GiB row (one pair).
The final output in each pair was restored into a fresh initialized target.
The later fixture includes a conversation record and a material result.
CPU and disk contention varied. Compare paths within a row before
attributing any difference across runs to the implementation.

| Input | Direct hold ms | Clone hold ms | Direct total s | Clone total s | Restore s |
| --- | ---: | ---: | ---: | ---: | ---: |
| 100 lessons, 128 MiB before | 808.73 | 162.49 | 1.446 | 1.751 | 1.305 |
| 100 lessons, 128 MiB after | 1043.67 | 239.57 | 1.892 | 2.399 | 2.055 |
| 128 MiB before | 1512.39 | 2.98 | 2.720 | 2.103 | 2.088 |
| 128 MiB after | 801.75 | 2.59 | 1.458 | 1.339 | 1.215 |
| 1 GiB under load | 6559.25 | 15.57 | 11.613 | 14.916 | 12.873 |

Automatic strategy, one run each during development. These include the
5 GiB zero-filled ZIP64 case and a separate replacement with 1 GiB of
random data already present. The latter checks retention of target-only data.
Hash comparison and fixture creation are outside the timed interval.

| Fixture | Strategy | Hold ms | Total s | Restore s | Peak backup worker MiB |
| --- | --- | ---: | ---: | ---: | ---: |
| 1 GiB | clone | 4.17 | 13.004 | 5.039 | 132 |
| 5 GiB sparse | clone | 5.01 | 48.508 | 36.825 | 132 |
| 100,000 small files | direct | 7943.86 | 9.751 | 19.778 | 263 |
| Replace 1 GiB | clone | 3.89 | 10.588 | 16.420 | 132 |
| 5,000 catalogue rows | clone | 3.88 | 0.786 | 1.349 | 132 |

The clone reduces time spent holding the writer lease for large media.
It adds per-file work. Direct streaming still blocks edits for seconds on
large collections of small files. The thresholds are provisional. Worker
RSS excludes helper processes. Server shutdown, initial draft flush and
session restart are outside the hold metric.

45 Node scenarios, three Rust tests and ten operational archive regression
tests passed. The scenarios cover interrupted rollback, lost rollback tree,
stale generations, actual HTTP saves, standalone extraction and injected
write or sync failures. Process termination cannot establish durability
after a physical power failure.

## Desktop integration check · 2027-01-02

With the shared container in automatic mode, one 1 GiB random fixture
held the writer lease for 5.059 ms. Creation took 20.709 s and the lab
restore took 8.304 s under concurrent compile and test load. These
measurements exclude the file picker, other windows' save acknowledgements
and desktop rendering. The desktop extracts to a separate folder only.

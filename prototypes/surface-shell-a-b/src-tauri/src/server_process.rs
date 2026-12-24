use std::{process::Child, sync::Mutex};

pub(super) struct ServerProcess(pub(super) Mutex<Option<RunningServer>>);

pub(super) struct RunningServer {
    pub(super) child: Child,
    #[cfg(all(target_os = "macos", not(debug_assertions)))]
    pub(super) approval: Option<std::sync::Arc<super::teacher_ai::ApprovalPipe>>,
}

#[cfg(any(not(debug_assertions), test))]
#[derive(Debug, PartialEq)]
pub(super) enum StartStatus {
    Ready,
    Cancelled,
    Failed,
}

impl ServerProcess {
    #[cfg(any(not(debug_assertions), test))]
    pub(super) fn start_status(&self, pid: u32, ready: bool) -> StartStatus {
        let Ok(mut slot) = self.0.lock() else {
            return StartStatus::Failed;
        };
        // Closing the window can itself cause EOF. A late reply must also
        // leave a replacement server from an updater rollback alone.
        let Some(server) = slot.as_mut().filter(|s| s.child.id() == pid) else {
            return StartStatus::Cancelled;
        };
        if ready && matches!(server.child.try_wait(), Ok(None)) {
            return StartStatus::Ready;
        }
        if let Some(server) = slot.take() {
            server.stop(false, false);
        }
        StartStatus::Failed
    }

    #[cfg(any(not(debug_assertions), test))]
    pub(super) fn wait_for_restart(
        &self,
        pid: u32,
        result: std::sync::mpsc::Receiver<bool>,
        timeout: std::time::Duration,
    ) -> bool {
        let ready = result.recv_timeout(timeout).unwrap_or(false);
        self.start_status(pid, ready) == StartStatus::Ready
    }

    pub(super) fn stop(&self, qa: bool, teacher_chat: bool) {
        if let Ok(mut slot) = self.0.lock() {
            if let Some(server) = slot.take() {
                server.stop(qa, teacher_chat);
            }
        }
    }
}

impl RunningServer {
    fn stop(self, qa: bool, teacher_chat: bool) {
        #[cfg(all(target_os = "macos", not(debug_assertions)))]
        if let Some(approval) = self.approval {
            approval.disconnect();
        }
        let mut child = self.child;
        // An approval check may already have reaped the process. Never
        // signal a PID that could now belong to a different process.
        if matches!(child.try_wait(), Ok(Some(_))) {
            return;
        }
        let graceful = if qa {
            drop(child.stdin.take());
            true
        } else {
            request_termination(&child, teacher_chat)
        };
        if graceful {
            // Detect prompt exits early while retaining the full cleanup window.
            use std::time::{Duration, Instant};
            let deadline = Instant::now() + Duration::from_secs(8);
            let mut delay = Duration::from_millis(5);
            loop {
                if matches!(child.try_wait(), Ok(Some(_))) {
                    return;
                }
                let remaining = deadline.saturating_duration_since(Instant::now());
                if remaining.is_zero() {
                    break;
                }
                std::thread::sleep(delay.min(remaining));
                delay = (delay * 2).min(Duration::from_millis(100));
            }
        }
        let _ = child.kill();
        let _ = child.wait();
    }
}

#[cfg(unix)]
fn request_termination(child: &Child, teacher_chat: bool) -> bool {
    teacher_chat
        && std::process::Command::new("/bin/kill")
            .args(["-TERM", &child.id().to_string()])
            .status()
            .is_ok_and(|status| status.success())
}

#[cfg(not(unix))]
fn request_termination(_: &Child, _: bool) -> bool {
    false
}

#[cfg(all(test, unix))]
mod tests {
    use super::*;
    use std::io::{BufRead, BufReader, Write};
    use std::process::{ChildStdout, Command, Stdio};

    fn waiting_server() -> (ServerProcess, u32, BufReader<ChildStdout>) {
        let mut child = Command::new("/bin/cat")
            .stdin(Stdio::piped())
            .stdout(Stdio::piped())
            .spawn()
            .unwrap();
        let pid = child.id();
        let reader = BufReader::new(child.stdout.take().unwrap());
        let server = RunningServer {
            child,
            #[cfg(all(target_os = "macos", not(debug_assertions)))]
            approval: None,
        };
        (ServerProcess(Mutex::new(Some(server))), pid, reader)
    }

    #[test]
    fn closing_during_start_cancels_both_eof_and_queued_navigation() {
        let (server, pid, mut reader) = waiting_server();
        server.stop(true, false);
        assert_eq!(reader.read_line(&mut String::new()).unwrap(), 0);
        assert_eq!(server.start_status(pid, false), StartStatus::Cancelled);
        assert_eq!(server.start_status(pid, true), StartStatus::Cancelled);
    }

    #[test]
    fn ready_does_not_open_a_server_that_exited_before_navigation() {
        let (server, pid, mut reader) = waiting_server();
        {
            let mut slot = server.0.lock().unwrap();
            let child = &mut slot.as_mut().unwrap().child;
            writeln!(child.stdin.take().unwrap(), "TAFELRAUM_READY 49317").unwrap();
            child.wait().unwrap();
        }
        let mut line = String::new();
        reader.read_line(&mut line).unwrap();
        assert_eq!(line.trim(), "TAFELRAUM_READY 49317");
        assert_eq!(server.start_status(pid, true), StartStatus::Failed);
        assert!(server.0.lock().unwrap().is_none());
    }

    #[test]
    fn update_recovery_requires_ready_and_rejects_late_navigation() {
        use std::{sync::mpsc, time::Duration};

        let (server, pid, _reader) = waiting_server();
        let (sender, receiver) = mpsc::channel();
        assert!(!server.wait_for_restart(pid, receiver, Duration::ZERO));
        assert!(sender.send(true).is_err());
        assert!(server.0.lock().unwrap().is_none());

        let (server, pid, _reader) = waiting_server();
        let (sender, receiver) = mpsc::channel();
        sender.send(true).unwrap();
        assert!(server.wait_for_restart(pid, receiver, Duration::from_secs(1)));
        server.stop(false, false);
    }

    #[test]
    fn failed_start_releases_only_the_matching_server() {
        let (server, pid, _reader) = waiting_server();
        assert_eq!(server.start_status(pid + 1, false), StartStatus::Cancelled);
        assert_eq!(server.start_status(pid, true), StartStatus::Ready);
        assert_eq!(server.start_status(pid, false), StartStatus::Failed);
        assert!(server.0.lock().unwrap().is_none());
    }
}

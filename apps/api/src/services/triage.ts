// Scan orchestration: mailbox -> minimized Jev state (#triage) -> Jev answers ->
// decisions (#triage), with bounded concurrency, per-message error isolation, and
// results sorted by score.

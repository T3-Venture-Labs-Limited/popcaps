# Security policy

Please do not report security problems in public issues.

Report them privately through [GitHub's private vulnerability reporting](https://github.com/T3-Venture-Labs-Limited/popcaps/security/advisories/new). Include what you found, how to reproduce it, and its impact. We will reply as soon as we can.

popcaps is designed to run on your own computer. The web app has no login and listens on localhost by default; do not expose it to the internet without authentication in front of it. Videos, captions and settings (including an optional API key) are stored in `POPCAPS_HOME` (default `~/.popcaps`).

# Security

This version of YanOS is archived and no longer runs as a public service. If you run your own copy and find a
vulnerability, please report it privately through GitHub (Security → Report a vulnerability) rather than in a
public issue, so a fix can be published before the details.

What YanOS relies on, in short: per-host `__Host-` session cookies, Origin and custom-header checks on every change,
each app on its own origin with a strict Content Security Policy, signed user headers for projects, an allow-listed
root helper instead of `sudo` in the core, and user secrets encrypted with AES-GCM under a master key kept outside the
repository. See [ARCHITECTURE.md](ARCHITECTURE.md) for the details.

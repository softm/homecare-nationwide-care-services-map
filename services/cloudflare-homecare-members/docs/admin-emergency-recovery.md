# Administrator emergency recovery (offline only)

No public recovery endpoint or master password is permitted. If both verified email and recovery code are lost, an authorized Cloudflare account operator must verify the administrator's identity out of band, record approval, and perform a controlled D1 maintenance transaction. Never create a replacement administrator or modify administrators.

The recovery operation must compare the existing credential snapshot, verify the target UUID is in administrators, reject pending deletion, replace password and recovery hashes, revoke sessions and outstanding email challenges atomically. Generate a fresh temporary password and recovery code offline; deliver securely to the verified administrator, never through GitHub, logs or SQL history in plaintext. Require immediate password change through the existing authenticated password endpoint.

Do not execute against production as part of this feature branch. A separate approved maintenance window and operator review are required. Until a tested offline execution utility is available, this document is a design only, not an executable recovery procedure.

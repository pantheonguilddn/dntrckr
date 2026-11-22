# Pantheon Tools v1.6.9-r54

## Guild Forum GIF upload reliability

- Reworked GIF uploads to use `multipart/form-data` with the original GIF file bytes instead of embedding the GIF as a large base64 JSON string.
- GIFs up to 8 MiB are supported on new posts, replies, and nested replies. The original bytes are preserved, so animation is not recompressed or flattened.
- Fixed the API validation that rejected an attachment-only GIF post or reply when its text field was empty. A GIF can now be submitted by itself or alongside text.
- The client previews animated GIFs with a temporary object URL and sends the original file in a multipart request. JPEG/PNG/WebP continue using the existing photo optimization flow.
- GIF data is split into 256 KiB binary chunks in `guild_forum_attachment_chunks` (`BLOB` storage). The post/reply row keeps only a compact marker; authenticated image endpoints reassemble the chunks and serve `image/gif`.
- The previous base64 chunk marker and original r53 direct-base64 GIF format remain readable. Existing JPEG/PNG/WebP uploads, photo previews, forum ownership/moderation rules, and existing attachments remain intact.
- The forum API creates the chunk table automatically on first use. `schema.sql` includes it for fresh installations. No manual SQL or external storage service is required.

## Automatic reset recovery for members who miss reset day

- Daily and weekly reset reconciliation checks each eligible character cell's server timestamp against the scheduled Manila reset boundary on every normal sync, even if the shared/per-member reset marker already says the cycle was processed.
- The signed-in member's tracked character list is resolved from their linked roster ID, or from their member/roster name when an older directory entry has no roster ID. This prevents an older registration record from leaving the member's characters outside the repair pass.
- A member who was offline on Saturday is repaired on their next normal app load/sync. No Saturday login is required.
- Only records older than the reset boundary are changed. Work recorded after the boundary is preserved.
- Old weekly completions and bounty notes are cleared through the existing per-character save outbox, with normal retry and server-acknowledgement behavior.
- If multiple weekly cycles were missed, stale task states and bounty notes are cleared on return, but old multi-week data is not falsely recorded as a single clean previous-week archive. Existing archives are preserved.

## Preserved

- No Tracker D1 character table, ownership model, authentication, Discord OAuth, Team Builder, member permissions, or forum edit/delete permissions changed.
- Existing forum posts, replies, photos, and older GIF attachments remain intact. No database reset or browser-storage clearing is required.
- Existing weekly archives are not overwritten by the multi-week repair-only path.
- All 31 Pages Function files are retained; only the forum attachment API is updated for GIF transport/storage. No new third-party service is required.

## Validation performed

- Inline JavaScript and Pages Function syntax checks.
- Multipart GIF API tests for GIF-only posts, GIF-only replies, nested replies, BLOB chunk storage/reassembly, and exact byte-for-byte GIF response with `image/gif` MIME type.
- GIF signature and 8 MiB limit checks; JPEG/PNG/WebP JSON upload path remains unchanged.
- Reset reconciliation tests for a member absent on reset day, already-current reset markers with stale cells, legacy roster-name fallback, post-boundary work preservation, other-owner isolation, bounty-note clearing, and multi-week archive safety.
- SQL schema/insert/select/delete checks, HTML structure, CSS parsing, build-marker consistency, and ZIP integrity checks.
- No live Cloudflare deployment or production D1 test was performed.

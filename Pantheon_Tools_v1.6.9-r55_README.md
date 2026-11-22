# Pantheon Tools v1.6.9-r55

## Guild Forum GIF display correction

- Fixed GIF rendering for attachments uploaded in r54. Cloudflare D1's Workers Binding API returns BLOB column values as ordinary JavaScript number arrays; the prior decoder only accepted ArrayBuffer, typed arrays, or legacy base64 strings.
- The attachment decoder now validates and converts numeric byte arrays to Uint8Array before concatenating chunks.
- This restores inline playback for animated GIFs on forum posts, replies, and nested replies without recompressing, flattening, or changing the stored bytes.
- Legacy base64-chunk and r53 data-URL GIF formats remain supported. JPEG, PNG, and WebP rendering is unchanged.
- No client-side placeholder is substituted for the actual image; the existing authenticated image endpoint and inline `image/gif` response remain in use.

## Preserved from r54

- The r54 automatic weekly/daily reset recovery for members who miss the Saturday reset is retained unchanged. A member's stale pre-reset cells and bounty notes are reconciled on their next normal app load/sync, while post-reset activity is preserved and other owners' records are unaffected.
- Forum GIF upload transport, 8 MiB limit, binary chunk storage, post/reply/nested-reply support, ownership checks, and moderation permissions are unchanged.
- No D1 schema migration, table change, data rewrite, browser-storage clearing, or reset is required. Existing r54 GIF chunks are read directly; no re-upload is needed.
- All Pages Function files are retained; only the forum attachment API decoder changed.

## Validation performed

- Unit-tested D1-style numeric-array BLOB decoding, Uint8Array, ArrayBuffer, ArrayBufferView, and legacy base64 chunk decoding.
- Verified reassembled GIF bytes match the original GIF byte-for-byte and retain the `GIF89a` header.
- Verified both post and comment attachment lookup paths use the same corrected decoder.
- JavaScript syntax, Pages Function syntax, HTML structure, CSS parsing, version marker consistency, and ZIP integrity checks.

No live Cloudflare deployment or production D1 test was performed.

# Pantheon Tools v1.6.9-r53

## Guild Forum animated GIF attachments

- Added animated GIF attachments to new Guild Forum posts and replies, including nested replies.
- GIFs are uploaded in their original format so animation is preserved; they are not passed through the JPEG canvas compressor.
- Added GIF selection and animated preview support to both the main post composer and reply composer.
- Existing JPEG, PNG, and WebP photo uploads continue to use the existing client-side resizing/compression path.
- Existing forum image endpoints now serve `image/gif` safely alongside JPEG, PNG, and WebP. Standard `<img>` rendering displays GIF animation in posts and replies.
- Existing edit behavior is retained: post/reply text can be edited while the existing image/GIF attachment remains unchanged.

## Attachment size and storage

- Animated GIFs are limited to 1 MiB each before upload. The original GIF is preserved without re-encoding.
- The API independently validates the GIF MIME type, `GIF87a` / `GIF89a` file signature, and encoded size. Static photo validation and existing ~250 KB compressed-photo target are unchanged.
- The 1 MiB GIF cap keeps each base64 attachment row comfortably below Cloudflare D1's documented 2,000,000-byte maximum string/BLOB/table-row size.
- Reuses the existing `image_data` and `image_mime` columns on `guild_forum_posts` and `guild_forum_comments`. No new table, column, manual SQL, R2 bucket, or D1 migration is required.
- Existing forum posts, replies, photos, permissions, moderation rules, and Tracker data are preserved.

## Validation

- JavaScript syntax checked for all inline scripts and Pages Functions.
- GIF upload helper tested to preserve the original GIF data URL and reject invalid signatures / files over 1 MiB.
- API validation tested for valid GIFs, invalid GIF signatures, unsupported MIME types, and oversize GIFs for both posts and replies.
- Confirmed image endpoints allow `image/gif` while retaining `X-Content-Type-Options: nosniff`.
- Confirmed version markers, HTML structure, CSS parsing, and ZIP integrity.
- No live Cloudflare deployment or production D1 upload test was performed.

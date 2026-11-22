# Pantheon Tools v1.6.9-r56

## Guild Forum GIF playback and storage compatibility

- Preserves r55's correction for Cloudflare D1 BLOB values, which are read by the Workers Binding API as ordinary numeric arrays.
- Extends the chunk decoder to accept numeric arrays, typed-array views, ArrayBuffer values, legacy base64 strings, and serialized Buffer-shaped values.
- Fixes the legacy GIF marker constant so older base64-chunk attachments can still be read.
- Validates the reconstructed byte count against the stored marker and checks the GIF87a/GIF89a signature before returning the inline image response.
- Existing r54/r55 binary GIF chunks, earlier base64-chunk GIFs, and JPEG/PNG/WebP attachments remain supported. Existing stored GIFs do not need to be re-uploaded.
- GIFs remain ordinary inline `<img>` elements served as `image/gif`, so supported browsers play the original animation natively. The uploaded bytes are not flattened or recompressed.

## Salary Calculator Clear button

- Adds a Clear button beside Share Receipt.
- Clear removes the income and stamp-count entries and restores the calculator defaults: 8 members, 5g per stamp, and 5% salary-holder cut.
- The breakdown receipt recalculates immediately to reflect the reset values.

## Preserved from r54/r55

- Weekly/daily reset recovery for members who miss Saturday remains unchanged.
- Forum multipart GIF uploads, 8 MiB limit, chunked D1 storage, post/reply/nested-reply support, authorization, and moderation permissions remain unchanged.
- Existing D1 data and schema are preserved. No migration, manual SQL, browser-storage clearing, or re-upload is required.

## Validation

- Tested D1-style numeric-array decoding and typed-array/ArrayBuffer/legacy base64 decoding.
- Tested byte-for-byte GIF chunk reassembly for post and reply image endpoints, including animated GIF frames.
- Tested the legacy GIF marker path and malformed/truncated chunk rejection.
- Tested Salary Calculator Clear restoring defaults and recalculating the receipt.
- Checked JavaScript syntax, release marker consistency, and ZIP integrity.

No live Cloudflare deployment or production D1 test was performed.
